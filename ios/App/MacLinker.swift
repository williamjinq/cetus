import CetusRemoteKit
import Foundation
import UIKit

/// Introduces the paired Macs to each other, so every Mac this iPhone knows
/// also knows the others (the Mac side is `backend/src/remote_mesh.rs`).
///
/// For each pair of Macs (A, B) not yet linked, it asks B for a fresh
/// pairing link (`mesh.offer`) and hands it to A (`mesh.pair`). A Mac that's
/// offline, or too old to know `mesh.*`, is skipped and picked up next time.
@MainActor
enum MacLinker {
    static let enabledKey = "linkMacs.enabled"
    private static let lastRunKey = "linkMacs.lastRun"
    private static let fingerprintKey = "linkMacs.fingerprint"
    /// How often a launch / foreground re-checks while nothing changed.
    private static let interval: TimeInterval = 6 * 3600

    static var enabled: Bool {
        UserDefaults.standard.object(forKey: enabledKey) as? Bool ?? true
    }

    private static var running = false

    struct Outcome {
        var linked = 0
        var reached = 0
        var total = 0
    }

    /// Runs when the set of Macs changed or it's been a while.
    static func linkIfDue(_ store: RemoteStore) {
        guard enabled, store.hosts.count >= 2 else { return }
        let d = UserDefaults.standard
        let fingerprint = store.hosts.map(\.sid).sorted().joined(separator: ",")
        let last = d.double(forKey: lastRunKey)
        let due = d.string(forKey: fingerprintKey) != fingerprint
            || Date().timeIntervalSince1970 - last > interval
        guard due else { return }
        Task { _ = await link(store) }
    }

    @discardableResult
    static func link(_ store: RemoteStore) async -> Outcome? {
        guard !running else { return nil }
        running = true
        defer { running = false }
        let hosts = store.hosts
        var outcome = Outcome(total: hosts.count)
        guard hosts.count >= 2 else { return outcome }

        // Open a short session to every Mac at once.
        let deviceId = store.deviceId
        let deviceName = UIDevice.current.name
        let peers = await withTaskGroup(of: Peer?.self) { group in
            for host in hosts {
                group.addTask { await Peer.open(host, deviceId: deviceId, deviceName: deviceName) }
            }
            var peers: [Peer] = []
            for await p in group { if let p { peers.append(p) } }
            return peers
        }
        defer { for p in peers { Task { await p.connection.close() } } }
        outcome.reached = peers.count

        for a in peers {
            for b in peers where b.sid != a.sid && !a.linked.contains(b.sid) {
                do {
                    let offer = try await b.connection.request("mesh.offer", ["for": .string(a.sid)])
                    guard let link = offer["link"].string else { continue }
                    let result = try await a.connection.request("mesh.pair", ["link": .string(link)])
                    if result["paired"].bool == true { outcome.linked += 1 }
                } catch {
                    // That Mac was removed from the circle, or went away.
                    continue
                }
            }
        }

        // Only a full pass counts; otherwise retry on the next foreground.
        if peers.count == hosts.count {
            let d = UserDefaults.standard
            d.set(Date().timeIntervalSince1970, forKey: lastRunKey)
            d.set(hosts.map(\.sid).sorted().joined(separator: ","), forKey: fingerprintKey)
        }
        return outcome
    }

    private struct Peer: Sendable {
        let sid: String
        let connection: RemoteConnection
        /// Macs this one already holds a working pairing with.
        let linked: Set<String>

        static func open(_ host: PairedHost, deviceId: String, deviceName: String) async -> Peer? {
            let c = RemoteConnection()
            do {
                try await c.connect(relay: host.relay, direct: host.direct, sid: host.sid, publicKey: host.publicKey)
                _ = try await c.hello(deviceId: deviceId, deviceName: deviceName, token: host.deviceToken, pairingSecret: nil)
                let status = try await c.request("mesh.status")
                let linked = (status["hosts"].array ?? [])
                    .filter { $0["status"].string != "unpaired" }
                    .compactMap { $0["id"].string }
                return Peer(sid: host.sid, connection: c, linked: Set(linked))
            } catch {
                await c.close()
                return nil
            }
        }
    }
}
