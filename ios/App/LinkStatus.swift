import SwiftUI

/// What the screens say about the connection. The socket itself connects,
/// drops and retries all the time on a phone; none of that is news until it
/// has gone on for a while. So this moves slowly: a drop that heals within
/// seconds never shows, opening the app starts out calm, and once the Mac
/// counts as offline the background retries don't change the wording. Only an
/// actual connection does.
enum LinkStatus: Equatable {
    case online
    /// Reaching the Mac. Saved content is on screen and nothing is wrong yet.
    case settling
    case offline(OfflineReason)
    case unpaired

    var isOffline: Bool {
        if case .offline = self { return true }
        return false
    }

    /// Why the Mac can't be reached, in two or three words. Nil while there is
    /// nothing the user should know.
    var problem: String? {
        switch self {
        case .online, .settling: nil
        case .offline(let reason): reason.title
        case .unpaired: "Not paired"
        }
    }

    /// Under a message that is waiting for the Mac.
    var pendingNote: String? {
        switch self {
        case .online, .settling: nil
        case .offline(.network): "Sends when you’re back online"
        case .offline: "Sends when your Mac is reachable"
        case .unpaired: "Pair your Mac again to send"
        }
    }
}

enum OfflineReason: Equatable {
    /// The phone has no internet.
    case network
    /// The relay is there, the Mac isn't.
    case mac
    case unreachable
    /// The Mac's key didn't match.
    case unverified

    var title: String {
        switch self {
        case .network: "No internet"
        case .mac: "Mac offline"
        case .unreachable: "Can’t reach Mac"
        case .unverified: "Couldn’t verify Mac"
        }
    }
}
