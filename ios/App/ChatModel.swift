import CetusRemoteKit
import Observation
import UIKit

struct OutgoingImage: Identifiable {
    let id = UUID()
    let preview: UIImage
    let jpeg: Data
    var base64: String { jpeg.base64EncodedString() }

    /// Downscaled JPEG, small enough for the Mac's relay uplink.
    init?(_ image: UIImage) {
        let scaled = image.downscaled(maxSide: 1600)
        guard let data = scaled.jpegData(compressionQuality: 0.8) else { return nil }
        preview = scaled
        jpeg = data
    }

    init(preview: UIImage, jpeg: Data) {
        self.preview = preview
        self.jpeg = jpeg
    }
}

/// One open conversation: its timeline plus the actions the chat screen takes.
@MainActor
@Observable
final class ChatModel {
    let conversationId: String
    private(set) var conversation: Conversation?
    private(set) var timeline = ChatTimeline()
    private(set) var loaded = false
    /// What's on screen is the cached copy from the last visit; the Mac's
    /// answer replaces it. Live events wait for that answer.
    private(set) var stale = false
    /// A failed request or run, shown where the reply would be.
    var error: String?
    /// Bumped by each message the user sends, for the scroll to follow.
    private(set) var sentTurn = 0
    /// The outgoing message already echoed in the timeline, and the id of
    /// that echo, until the Mac has taken it.
    private var inFlight: (message: UUID, echo: Int?)?
    var sending: Bool { inFlight != nil }
    private var needsHistoryAfterSend = false
    private var receivedEventDuringSend = false
    /// Replies that came to their end while this chat was following along.
    private(set) var finishedTurns = 0
    private var stopping = false
    private(set) var retrying = false
    private(set) var forking = false
    /// Shown as an alert: the transcript's error row offers Retry, which
    /// would rerun the turn.
    var problem: Problem?
    struct Problem {
        let title: String
        let message: String
    }
    /// The error on screen is a failed history load; the next good one clears it.
    private var loadFailed = false
    /// The unsent composer text and photos, saved per chat (DraftStore).
    var draft: String {
        didSet {
            guard draft != oldValue, !applyingRemoteDraft else { return }
            DraftStore.setText(draft, for: draftKey)
            store?.scheduleDraftPush(draftKey)
        }
    }
    @ObservationIgnored private var applyingRemoteDraft = false
    var images: [OutgoingImage] {
        didSet { if images.map(\.id) != oldValue.map(\.id) { DraftStore.setImages(images, for: draftKey) } }
    }
    private var draftKey: String { DraftStore.key(for: conversationId) }

    /// Take the Mac's newer copy of this chat's draft text.
    func adoptDraft(_ text: String) {
        guard text != draft else { return }
        applyingRemoteDraft = true
        draft = text
        applyingRemoteDraft = false
    }

    func remoteDraftChanged(_ remote: RemoteDraft?) {
        if let remote, remote.key == draftKey { adoptDraft(remote.text) }
    }

    func syncDraft() async {
        if let text = await store?.pullDraft(draftKey) { adoptDraft(text) }
    }
    private weak var store: RemoteStore?
    /// Snapshot requests in flight, and the stream events that arrived
    /// meanwhile: the reply decides which of them it already holds.
    private var loads = 0
    private var arrived: [(event: JSON, seq: Int?)] = []
    /// Streamed words waiting to be drawn together (see `apply`).
    private var buffered: [JSON] = []
    private var flushTask: Task<Void, Never>?

    init(conversationId: String, store: RemoteStore) {
        self.conversationId = conversationId
        self.store = store
        conversation = store.conversations.first { $0.id == conversationId }
        let key = DraftStore.key(for: conversationId)
        draft = DraftStore.text(key)
        images = DraftStore.images(key)
    }

    var running: Bool { timeline.running || (store?.running.contains(conversationId) ?? false) }

    /// When the open turn began. A run this screen first saw mid-way counts
    /// from then.
    var turnStartedAt: Date { timeline.turnStartedAt ?? seenRunningAt }
    private let seenRunningAt = Date()

    /// Back on screen after a while away from the events: what's here is a
    /// cached copy until the Mac answers.
    func resume() {
        guard loaded, !sending else { return }
        dropBuffer()
        timeline.pause()
        stale = true
        conversation = store?.conversations.first { $0.id == conversationId } ?? conversation
    }

    /// Show the last-seen copy of this chat while the Mac is asked.
    func showCached() async {
        guard !loaded, !sending, let host = store?.selectedHostId,
              let cached = await SnapshotCache.chat(host: host, id: conversationId),
              !loaded, !sending, timeline.messages.isEmpty
        else { return }
        timeline = ChatTimeline(snapshot: cached, cached: true)
        _ = timeline.takeError()
        if let c = Conversation(cached["conversation"]) { conversation = c }
        stale = true
        loaded = true
    }

    func load() async {
        guard let store else { return }
        if sending {
            needsHistoryAfterSend = true
            return
        }
        let initialTurn = sentTurn
        do {
            #if DEBUG
            // `-demoSnapshot <file>`: render a saved conversations.get reply.
            if let path = UserDefaults.standard.string(forKey: "demoSnapshot") {
                let snapshot = try JSONDecoder().decode(JSON.self, from: Data(contentsOf: URL(fileURLWithPath: path)))
                timeline = ChatTimeline(snapshot: snapshot)
                error = timeline.takeError()
                if let c = Conversation(snapshot["conversation"]) { conversation = c }
                loaded = true
                return
            }
            #endif
            guard store.state == .connected else { return }
            loads += 1
            defer {
                loads -= 1
                if loads == 0 { arrived = [] }
            }
            let snapshot = try await store.request("conversations.get", ["id": .string(conversationId)])
            guard initialTurn == sentTurn else {
                if sending { needsHistoryAfterSend = true } else { Task { await load() } }
                return
            }
            var fresh = ChatTimeline(snapshot: snapshot)
            // Events newer than the snapshot go on top of it. A Mac that
            // doesn't number its events can't say which ones those are.
            var refetch = false
            for (event, seq) in arrived where seq.map({ $0 > fresh.liveSeq }) ?? false {
                if fresh.apply(event) == .refetch { refetch = true }
            }
            let failure = fresh.takeError()
            fresh.adoptIds(from: timeline)
            dropBuffer()
            timeline = fresh
            stale = false
            if let host = store.selectedHostId {
                SnapshotCache.saveChat(snapshot, host: host, id: conversationId)
            }
            if let c = Conversation(snapshot["conversation"]) { conversation = c }
            loaded = true
            store.confirm(lastUserText: fresh.lastUserText, in: conversationId)
            // A run's error outlives the reload that follows its end.
            if loadFailed { error = nil }
            loadFailed = false
            if let failure { error = failure }
            if refetch { Task { await load() } }
            Task { await syncDraft() }
        } catch {
            // The cached copy stays up; reconnecting reloads it (`resync`).
            // An error row here would offer Retry, which reruns the turn.
            // A lost connection isn't an error either: the next one loads.
            if loaded || RemoteError.isConnection(error) || error is CancellationError { return }
            self.error = error.localizedDescription
            loadFailed = true
        }
    }

    func apply(_ event: JSON, seq: Int? = nil) {
        if loads > 0 { arrived.append((event, seq)) }
        // Already part of the snapshot on screen.
        if let seq, seq <= timeline.liveSeq { return }
        // The cached copy can't take events; the snapshot on its way will.
        if stale { return }
        if event["type"].string == "agent_start" { error = nil }
        if sending { receivedEventDuringSend = true }
        // Words stream in faster than they can be read. Drawing them a few
        // times a second keeps scrolling smooth during a reply; everything
        // else shows at once, after the words before it.
        if Self.isDelta(event) {
            buffered.append(event)
            guard flushTask == nil else { return }
            flushTask = Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(70))
                guard !Task.isCancelled else { return }
                self?.flush()
            }
            return
        }
        flush(then: event)
    }

    private static func isDelta(_ e: JSON) -> Bool {
        switch e["type"].string {
        case "tool_execution_update": true
        case "message_update": e["assistantMessageEvent"]["type"].string?.hasSuffix("_delta") == true
        default: false
        }
    }

    private func flush(then event: JSON? = nil) {
        flushTask?.cancel()
        flushTask = nil
        var next = timeline
        var effect = ChatTimeline.Effect.none
        for e in buffered + (event.map { [$0] } ?? []) where next.apply(e) == .refetch { effect = .refetch }
        buffered = []
        let failure = next.takeError()
        if timeline.running, !next.running {
            if failure == nil, !stopping { finishedTurns += 1 }
            stopping = false
        }
        timeline = next
        if let failure { error = failure }
        if effect == .refetch { Task { await load() } }
    }

    private func dropBuffer() {
        flushTask?.cancel()
        flushTask = nil
        buffered = []
    }

    /// Roll the last turn out of the history and run it again, so a failed
    /// or empty turn doesn't stay in the context.
    func retry() async {
        guard !retrying, let store else { return }
        retrying = true
        defer { retrying = false }
        if loadFailed {
            await load()
            return
        }
        let onScreen = timeline.messages.last { $0.role == .user }?.blocks.compactMap { b -> String? in
            if case .text(_, let t, _) = b { return t }
            return nil
        }.joined(separator: "\n\n")
        do {
            let text: String
            do {
                text = try await store.request("conversations.retry", ["id": .string(conversationId)])["text"].string ?? ""
                await load()
            } catch {
                // The send never reached the session: resend what's on screen.
                guard error.localizedDescription.contains("nothing to retry"), let onScreen, !onScreen.isEmpty else { throw error }
                text = onScreen
            }
            // Sending echoes it again.
            if let last = timeline.messages.last, last.role == .user {
                timeline.removeMessage(last.id, running: false)
            }
            error = nil
            loadFailed = false
            // Through the outbox: the turn is already rolled back on the Mac,
            // so its text must not get lost with the connection.
            store.post(OutgoingMessage(text: text, images: []), to: conversationId)
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// The cached copy may be out of step with the Mac's history.
    var canFork: Bool { loaded && !stale && !forking && !timeline.messages.isEmpty && store?.state == .connected }

    /// Branch into a new chat and open it, unless the reader has left.
    func fork(at historyIndex: Int? = nil) async {
        guard canFork, let store else { return }
        forking = true
        defer { forking = false }
        do {
            let c = try await store.fork(conversationId, at: historyIndex)
            if store.activeChat === self { store.pendingOpen = c.id }
        } catch {
            problem = Problem(title: "Couldn’t Fork Chat", message: error.localizedDescription)
        }
    }

    func conversationChanged(_ c: Conversation) {
        if c.id == conversationId { conversation = c }
    }

    /// Works with or without the Mac: what can't go out now waits in the
    /// outbox and is on screen either way.
    func send() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        let photos = images
        guard !text.isEmpty || !photos.isEmpty, let store else { return }
        draft = ""
        images = []
        // Mid-run, follow-ups queue (as on the desktop); Steer sends one now.
        if running {
            store.enqueue(text, images: photos, for: conversationId)
            return
        }
        sentTurn += 1
        store.post(OutgoingMessage(text: text, images: photos), to: conversationId)
    }

    /// The first message of a chat just created on the Mac.
    func sendFirst(_ text: String, photos: [OutgoingImage], store: RemoteStore) {
        loaded = true
        store.activeChat = self
        store.remember(self)
        store.post(OutgoingMessage(text: text, images: photos), to: conversationId)
    }

    // MARK: Delivery (called by the store's outbox)

    /// Messages the Mac hasn't taken, minus the one the timeline shows.
    var pending: [OutgoingMessage] {
        (store?.outbox[conversationId] ?? []).filter {
            if $0.id == inFlight?.message { return false }
            // Its answer got lost, but the history has it.
            return !($0.attempted && !stale && $0.status != .failed(RemoteStore.unconfirmed)
                && $0.text == timeline.lastUserText)
        }
    }

    func shows(_ item: OutgoingMessage) -> Bool { inFlight?.message == item.id }

    /// The message goes over the wire now: it joins the transcript.
    func echo(_ item: OutgoingMessage) {
        flush()
        error = nil
        stopping = false
        receivedEventDuringSend = false
        timeline.appendUser(item.text, images: item.images.map(\.jpeg))
        inFlight = (item.id, timeline.messages.last?.id)
        sentTurn += 1
    }

    func delivered(_ item: OutgoingMessage) {
        inFlight = nil
        if needsHistoryAfterSend || stale || !loaded {
            needsHistoryAfterSend = false
            Task { await load() }
        }
    }

    /// The send failed. True when the Mac evidently has the message anyway.
    func undelivered(_ item: OutgoingMessage, wasRunning: Bool) -> Bool {
        guard let sent = inFlight, sent.message == item.id else { return false }
        inFlight = nil
        needsHistoryAfterSend = false
        Task { await load() }
        if receivedEventDuringSend, !wasRunning { return true }
        if let echo = sent.echo { timeline.removeMessage(echo, running: wasRunning) }
        return false
    }

    func resend(_ item: OutgoingMessage) { store?.resend(item.id, in: conversationId) }

    func discard(_ item: OutgoingMessage) { store?.discard(item.id, from: conversationId) }

    /// Pull an unsent message back into the composer.
    func editPending(_ item: OutgoingMessage) {
        discard(item)
        putBack(item)
    }

    private func putBack(_ item: OutgoingMessage) {
        draft = draft.isEmpty ? item.text : draft + "\n" + item.text
        images += item.images
    }

    var queued: [OutgoingMessage] { store?.queued[conversationId] ?? [] }

    func steer(_ item: OutgoingMessage) {
        store?.steerQueued(item.id, in: conversationId)
    }

    func removeQueued(_ item: OutgoingMessage) {
        store?.removeQueued(item.id, from: conversationId)
    }

    /// Pull a queued message back into the composer.
    func editQueued(_ item: OutgoingMessage) {
        removeQueued(item)
        putBack(item)
    }

    func abort() async {
        stopping = true
        _ = try? await store?.request("conversations.abort", ["id": .string(conversationId)])
    }

    /// An approval answered elsewhere (a notification action).
    func controlAnswered(_ requestKey: String) {
        timeline.removeControl(requestKey)
    }

    func respond(_ control: ControlRequest, allow: Bool, answers: [String: String] = [:]) async {
        guard let store else { return }
        var params: [String: JSON] = [
            "id": .string(conversationId),
            "requestId": control.raw["requestId"],
            "response": control.response(allow: allow, answers: answers),
        ]
        if let source = control.source { params["source"] = .string(source) }
        do {
            _ = try await store.request("conversations.control", .object(params))
            timeline.removeControl(control.requestKey)
            PushCenter.shared.clearDelivered(requestId: control.requestKey)
        } catch {
            problem = Problem(title: "Answer Not Sent", message: error.localizedDescription)
        }
    }

}

extension UIImage {
    func downscaled(maxSide: CGFloat) -> UIImage {
        let longest = max(size.width, size.height)
        guard longest > maxSide else { return self }
        let scale = maxSide / longest
        let target = CGSize(width: size.width * scale, height: size.height * scale)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        return UIGraphicsImageRenderer(size: target, format: format).image { _ in
            draw(in: CGRect(origin: .zero, size: target))
        }
    }
}
