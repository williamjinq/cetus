import CetusRemoteKit
import Foundation

/// The RSI projects of the selected Mac, and what they are waiting for.
struct RsiState {
    var projects: [RsiProject] = []
    /// Every project's inbox: open items, plus recently resolved ones.
    var inbox: [RsiInboxItem] = []
    /// Runs stopped mid-turn on a question or permission, as chat ids.
    var asks: Set<String> = []
    var records: [String: RsiRecord] = [:]
    var loaded = false
    /// The Mac runs a Cetus that can't send projects to a phone yet.
    var unsupported = false

    /// Replies as last seen, for the cache.
    var rawList: JSON = .null
    var rawRecords: [String: JSON] = [:]
    /// The project version each record was read at.
    var recordVersions: [String: String] = [:]

    init() {}

    init(cached j: JSON) {
        apply(j["list"])
        for (id, raw) in j["records"].object ?? [:] {
            rawRecords[id] = raw
            records[id] = RsiRecord(raw)
        }
    }

    mutating func apply(_ list: JSON) {
        rawList = list
        projects = (list["owners"].array ?? []).compactMap(RsiProject.init)
        inbox = (list["inbox"].array ?? []).compactMap(RsiInboxItem.init)
        asks = Set((list["asks"].array ?? []).compactMap(\.string))
        loaded = true
        unsupported = false
        let ids = Set(projects.map(\.id))
        records = records.filter { ids.contains($0.key) }
        rawRecords = rawRecords.filter { ids.contains($0.key) }
    }

    var cache: JSON { ["list": rawList, "records": .object(rawRecords)] }

    func project(_ id: String) -> RsiProject? { projects.first { $0.id == id } }

    /// Undecided items, the one that has waited longest first.
    var open: [RsiInboxItem] {
        inbox.filter { $0.isOpen && project($0.projectId) != nil }
            .sorted { ($0.createdAt ?? .distantPast) < ($1.createdAt ?? .distantPast) }
    }

    /// Projects whose latest run can't go on without an answer.
    var blocked: [RsiProject] {
        projects.filter { $0.lastConversationId.map(asks.contains) ?? false }
    }

    var waitingCount: Int { open.count + blocked.count }
}

extension RemoteStore {
    func isRunning(_ p: RsiProject) -> Bool { p.lastConversationId.map(running.contains) ?? false }

    func refreshRsi() async {
        guard let host = selectedHostId else { return }
        do {
            let list = try await request("owners.list")
            guard host == selectedHostId else { return }
            rsi.apply(list)
        } catch RemoteError.server(let message) where message.contains("unknown method") {
            if host == selectedHostId {
                rsi = RsiState()
                rsi.unsupported = true
            }
            return
        } catch { return }
        // The numbers and rules behind each project, when they may have changed.
        for p in rsi.projects where rsi.recordVersions[p.id] != p.version {
            guard !Task.isCancelled else { return }
            await loadRecord(p)
            guard host == selectedHostId else { return }
        }
        SnapshotCache.saveRsi(rsi.cache, host: host)
    }

    func loadRecord(_ p: RsiProject) async {
        let host = selectedHostId
        guard let raw = try? await request("owners.get", ["id": .string(p.id)]), host == selectedHostId else { return }
        rsi.rawRecords[p.id] = raw
        rsi.records[p.id] = RsiRecord(raw)
        rsi.recordVersions[p.id] = p.version
    }

    /// One action can set off several events; answer them with one refresh.
    private func refreshRsiSoon() {
        guard rsiTask == nil else { return }
        rsiTask = Task {
            try? await Task.sleep(for: .milliseconds(400))
            guard !Task.isCancelled else { return }
            rsiTask = nil
            await refreshRsi()
        }
    }

    func rsiEvent(_ envelope: JSON) {
        switch envelope["type"].string {
        case "owner_updated", "owner_deleted", "owner_inbox_added", "owner_inbox_updated", "owner_run_started":
            refreshRsiSoon()
        case "pi_event":
            // A run that stops for an answer, or got one.
            switch envelope["event"]["type"].string {
            case "cli_control_request", "cli_control_resolved", "agent_end":
                if let id = envelope["conversationId"].string, rsi.projects.contains(where: { $0.lastConversationId == id }) {
                    refreshRsiSoon()
                }
            default: break
            }
        default: break
        }
    }

    /// Optimistic: the item leaves the screen before the Mac answers, and
    /// comes back if the Mac refuses.
    func resolve(_ item: RsiInboxItem, _ decision: String, response: String) async throws {
        let done = ["approve": "approved", "reject": "rejected", "answer": "answered"][decision] ?? "dismissed"
        mark(item.id, status: done, response: response)
        PushCenter.shared.clearDelivered(inboxId: item.id)
        do {
            _ = try await request("owners.resolve", [
                "item": .string(item.id), "decision": .string(decision), "response": .string(response),
            ])
        } catch RemoteError.server(let message) where message.hasPrefix("already ") {
            // Decided on the Mac first; the refresh brings what was decided.
        } catch {
            mark(item.id, status: "open", response: "")
            throw error
        }
        await refreshRsi()
    }

    private func mark(_ id: String, status: String, response: String) {
        guard let i = rsi.inbox.firstIndex(where: { $0.id == id }) else { return }
        rsi.inbox[i].status = status
        rsi.inbox[i].response = response
    }

    /// Guidance the agent keeps and acts on now. Returns the run's chat id.
    func messageProject(_ id: String, _ text: String) async throws -> String? {
        let run = try await request("owners.message", ["id": .string(id), "message": .string(text)])
        refreshRsiSoon()
        return run["id"].string
    }

    func runProject(_ id: String, kind: String) async throws {
        _ = try await request("owners.run", ["id": .string(id), "kind": .string(kind)])
        refreshRsiSoon()
    }

    func setPaused(_ id: String, _ paused: Bool) async throws {
        _ = try await request("owners.setPaused", ["id": .string(id), "paused": .bool(paused)])
        await refreshRsi()
    }

    func stopRun(_ conversationId: String) async throws {
        _ = try await request("conversations.abort", ["id": .string(conversationId)])
    }
}
