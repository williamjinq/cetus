import CetusRemoteKit
import Foundation
import UIKit

/// A message on its way to the Mac: sent from the composer, or a follow-up
/// queued behind the current run.
struct OutgoingMessage: Identifiable {
    enum Status: Equatable {
        case waiting
        case sending
        /// Won't go out again by itself; says why.
        case failed(String)
    }

    /// Goes along with the send, so the Mac can tell a repeat from a new message.
    let id: UUID
    var text: String
    var images: [OutgoingImage]
    var status = Status.waiting
    /// It went over the wire at least once: the Mac may already have it.
    var attempted = false
    /// Goes into the run in progress instead of waiting for it to end.
    var steer = false
    let createdAt = Date()

    var isFailed: Bool {
        if case .failed = status { return true }
        return false
    }

    init(id: UUID = UUID(), text: String, images: [OutgoingImage], steer: Bool = false) {
        self.id = id
        self.text = text
        self.images = images
        self.steer = steer
    }
}

/// Everything typed but not yet taken by the Mac, kept on disk per paired Mac
/// so it survives a dead connection, the app being killed, and a relaunch.
enum OutboxFile {
    struct Contents {
        var outbox: [String: [OutgoingMessage]] = [:]
        var queued: [String: [OutgoingMessage]] = [:]
    }

    private struct Saved: Codable {
        var outbox: [String: [Item]]
        var queued: [String: [Item]]
    }

    private struct Item: Codable {
        var id: UUID
        var text: String
        var images: [Data]
        var failure: String?
        var attempted: Bool
        var steer: Bool

        init(_ m: OutgoingMessage) {
            id = m.id
            text = m.text
            images = m.images.map(\.jpeg)
            if case .failed(let why) = m.status { failure = why }
            attempted = m.attempted
            steer = m.steer
        }

        var message: OutgoingMessage {
            var m = OutgoingMessage(id: id, text: text, images: images.compactMap(OutgoingImage.init(jpeg:)), steer: steer)
            m.attempted = attempted
            if let failure { m.status = .failed(failure) }
            return m
        }
    }

    /// One at a time and in order, so an older state never lands last.
    private static let disk = DispatchQueue(label: "dev.cetus.mobile.outbox", qos: .userInitiated)

    private static func url(_ host: String) -> URL {
        URL.applicationSupportDirectory.appending(path: "Outbox", directoryHint: .isDirectory)
            .appending(path: "\(host).json")
    }

    static func load(host: String) -> Contents {
        disk.sync {
            guard let data = try? Data(contentsOf: url(host)),
                  let saved = try? JSONDecoder().decode(Saved.self, from: data) else { return Contents() }
            return Contents(outbox: saved.outbox.mapValues { $0.map(\.message) },
                            queued: saved.queued.mapValues { $0.map(\.message) })
        }
    }

    static func save(_ contents: Contents, host: String) {
        let saved = Saved(outbox: contents.outbox.mapValues { $0.map(Item.init) },
                          queued: contents.queued.mapValues { $0.map(Item.init) })
        disk.async {
            let file = url(host)
            guard !(saved.outbox.isEmpty && saved.queued.isEmpty) else {
                try? FileManager.default.removeItem(at: file)
                return
            }
            guard let data = try? JSONEncoder().encode(saved) else { return }
            try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? data.write(to: file, options: .atomic)
        }
    }

    static func forget(host: String) {
        disk.async { try? FileManager.default.removeItem(at: url(host)) }
    }
}

extension RemoteStore {
    func loadOutbox() {
        guard let host = selectedHostId, !isDemo else { return }
        let saved = OutboxFile.load(host: host)
        outbox = saved.outbox
        queued = saved.queued
    }

    func saveOutbox() {
        guard let host = selectedHostId, !isDemo else { return }
        OutboxFile.save(.init(outbox: outbox, queued: queued), host: host)
    }

    // MARK: Sending

    /// Take a message for a chat. It goes out now, or as soon as the Mac is
    /// reachable; either way it is on disk first.
    func post(_ message: OutgoingMessage, to id: String) {
        outbox[id, default: []].append(message)
        saveOutbox()
        pump(id)
    }

    func resend(_ messageId: UUID, in id: String) {
        edit(messageId, in: id) {
            $0.status = .waiting
            // The user asked for it: a fresh send, whatever became of the last.
            if !self.sendOnce { $0.attempted = false }
        }
        saveOutbox()
        pump(id)
    }

    func discard(_ messageId: UUID, from id: String) {
        outbox[id]?.removeAll { $0.id == messageId }
        if outbox[id]?.isEmpty == true { outbox[id] = nil }
        saveOutbox()
    }

    private func edit(_ messageId: UUID, in id: String, _ change: (inout OutgoingMessage) -> Void) {
        guard let i = outbox[id]?.firstIndex(where: { $0.id == messageId }) else { return }
        change(&outbox[id]![i])
    }

    /// Everything that waited for the Mac, once its run states are known.
    func pumpAll() {
        for (id, items) in outbox {
            for item in items where item.attempted && !sendOnce && item.status == .waiting {
                edit(item.id, in: id) { $0.status = .failed(Self.unconfirmed) }
            }
            pump(id)
        }
    }

    static let unconfirmed = "The connection dropped while sending. Check the chat before trying again."

    /// Send a chat's next waiting message, one at a time and in order.
    func pump(_ id: String) {
        guard state == .connected, runsKnown, !delivering.contains(id),
              let item = outbox[id]?.first(where: { $0.status == .waiting }) else { return }
        // A run is going: join the follow-ups, as if typed now. One that may
        // have started that very run goes out again and the Mac drops it.
        if running.contains(id), !item.steer, !item.attempted {
            outbox[id]?.removeAll { $0.id == item.id }
            if outbox[id]?.isEmpty == true { outbox[id] = nil }
            queued[id, default: []].append(item)
            saveOutbox()
            pump(id)
            return
        }
        delivering.insert(id)
        edit(item.id, in: id) { $0.status = .sending; $0.attempted = true }
        saveOutbox()
        let host = selectedHostId
        let wasRunning = running.contains(id)
        // A repeat may be in the history already, its run even over: it stays a
        // pending bubble until the fresh history says where it belongs, and
        // the run shows once the Mac reports it.
        if !item.attempted { running.insert(id) }
        if !item.attempted, let chat = activeChat, chat.conversationId == id { chat.echo(item) }
        Task {
            var failure: OutgoingMessage.Status?
            do {
                try await send(item, to: id)
            } catch {
                if !RemoteError.isConnection(error) {
                    failure = .failed(error.localizedDescription)
                } else {
                    failure = sendOnce ? .waiting : .failed(Self.unconfirmed)
                }
            }
            delivering.remove(id)
            // Switched to another Mac meanwhile: its outbox is on screen now,
            // and this message waits in the old one's file.
            guard host == selectedHostId else { return }
            let chat = activeChat?.conversationId == id ? activeChat : nil
            if let failure {
                if !wasRunning, !item.attempted { running.remove(id) }
                // The reply already streaming in proves the Mac has it.
                if chat?.undelivered(item, wasRunning: wasRunning) == true {
                    discard(item.id, from: id)
                } else {
                    edit(item.id, in: id) { $0.status = failure }
                    saveOutbox()
                }
            } else {
                // Not echoed: its row comes with the history, so get that first.
                if let chat, !chat.shows(item) { await chat.load() }
                discard(item.id, from: id)
                chat?.delivered(item)
                // A run can be over before its send is answered.
                if !running.contains(id) { drainQueue(id) }
            }
            pump(id)
        }
    }

    private func send(_ item: OutgoingMessage, to id: String) async throws {
        var params: [String: JSON] = [
            "id": .string(id),
            "clientId": .string(item.id.uuidString),
            "message": .string(item.text.isEmpty ? "Please look at these images." : item.text),
        ]
        if !item.images.isEmpty {
            params["images"] = .array(item.images.map {
                ["type": "image", "data": .string($0.base64), "mimeType": "image/jpeg"]
            })
        }
        _ = try await request("conversations.send", .object(params))
    }

    /// The chat's fresh history ends in a message whose answer got lost: it
    /// did arrive.
    func confirm(lastUserText: String?, in id: String) {
        guard let lastUserText else { return }
        for item in outbox[id] ?? [] where item.status == .failed(Self.unconfirmed)
            && item.text.trimmingCharacters(in: .whitespacesAndNewlines) == lastUserText {
            discard(item.id, from: id)
        }
    }

    // MARK: Follow-up queue

    func enqueue(_ text: String, images: [OutgoingImage], for id: String) {
        queued[id, default: []].append(OutgoingMessage(text: text, images: images))
        saveOutbox()
    }

    func removeQueued(_ itemId: UUID, from id: String) {
        queued[id]?.removeAll { $0.id == itemId }
        if queued[id]?.isEmpty == true { queued[id] = nil }
        saveOutbox()
    }

    /// Deliver a queued message now: pi and Claude Code inject it into the
    /// current run, Codex interrupts and resumes.
    func steerQueued(_ itemId: UUID, in id: String) {
        guard var item = queued[id]?.first(where: { $0.id == itemId }) else { return }
        item.steer = true
        removeQueued(itemId, from: id)
        post(item, to: id)
    }

    /// The run ended: the next follow-up goes out.
    func drainQueue(_ id: String) {
        guard !running.contains(id), let next = queued[id]?.first,
              outbox[id]?.contains(where: { !$0.isFailed }) != true else { return }
        removeQueued(next.id, from: id)
        post(next, to: id)
    }
}

