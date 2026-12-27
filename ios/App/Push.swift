import CetusRemoteKit
import SwiftUI
import UIKit
import UserNotifications

/// Push notifications from paired Macs: approvals and questions an agent is
/// blocked on, and finished runs. The Mac seals the text with a per-Mac key
/// this phone generated (PushKeys); the relay sends it through APNs; the
/// notification service extension decrypts it before it shows.
@MainActor
@Observable
final class PushCenter {
    static let shared = PushCenter()

    static let approvalCategory = "CETUS_APPROVAL"
    static let questionCategory = "CETUS_QUESTION"
    static let doneCategory = "CETUS_DONE"
    static let allowAction = "CETUS_ALLOW"
    static let denyAction = "CETUS_DENY"

    /// APNs device token, hex. Nil until iOS hands one over.
    private(set) var deviceToken: String?
    private(set) var authorization: UNAuthorizationStatus = .notDetermined

    var approvals: Bool = UserDefaults.standard.object(forKey: "push.approvals") as? Bool ?? true {
        didSet { UserDefaults.standard.set(approvals, forKey: "push.approvals"); changed() }
    }
    var finished: Bool = UserDefaults.standard.object(forKey: "push.finished") as? Bool ?? true {
        didSet { UserDefaults.standard.set(finished, forKey: "push.finished"); changed() }
    }
    /// The Mac holds pushes for two minutes while you're using it, and sends
    /// them only if you didn't deal with them there.
    var quietWhenMacActive: Bool = UserDefaults.standard.object(forKey: "push.quietWhenMacActive") as? Bool ?? true {
        didSet { UserDefaults.standard.set(quietWhenMacActive, forKey: "push.quietWhenMacActive"); changed() }
    }

    /// Called when the token or a preference changes, so the connected Mac
    /// gets the new registration.
    @ObservationIgnored var onChange: (() -> Void)?
    /// Opens a chat (a tapped notification).
    @ObservationIgnored var open: ((_ sid: String, _ conversationId: String, _ inboxId: String?) -> Void)? {
        didSet {
            // A tap that cold-launched the app can land before the store is up.
            if let open, let (sid, conv, inbox) = queuedOpen {
                queuedOpen = nil
                open(sid, conv, inbox)
            }
        }
    }
    @ObservationIgnored private var queuedOpen: (String, String, String?)?

    /// `inboxId`: what an RSI project asked, which opens instead of the chat.
    func openChat(sid: String, conversationId: String, inboxId: String? = nil) {
        if let open { open(sid, conversationId, inboxId) } else { queuedOpen = (sid, conversationId, inboxId) }
    }
    /// Answers an approval from a notification action.
    @ObservationIgnored var answer: ((_ sid: String, _ conversationId: String, _ requestId: String, _ allow: Bool) async -> Bool)?
    /// The chat on screen, whose banners would only repeat it.
    @ObservationIgnored var visibleConversation: (() -> String?)?

    static var environment: String {
        #if DEBUG
        "sandbox"
        #else
        "production"
        #endif
    }

    private func changed() { onChange?() }

    func registerCategories() {
        let allow = UNNotificationAction(identifier: Self.allowAction, title: "Allow", options: [.authenticationRequired])
        let deny = UNNotificationAction(identifier: Self.denyAction, title: "Deny", options: [.authenticationRequired, .destructive])
        UNUserNotificationCenter.current().setNotificationCategories([
            UNNotificationCategory(identifier: Self.approvalCategory, actions: [allow, deny], intentIdentifiers: []),
            UNNotificationCategory(identifier: Self.questionCategory, actions: [], intentIdentifiers: []),
            UNNotificationCategory(identifier: Self.doneCategory, actions: [], intentIdentifiers: []),
        ])
    }

    /// Ask once (after pairing), then keep the APNs token fresh every launch.
    func requestAuthorization() async {
        let center = UNUserNotificationCenter.current()
        var status = await center.notificationSettings().authorizationStatus
        if status == .notDetermined {
            _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
            status = await center.notificationSettings().authorizationStatus
        }
        authorization = status
        if status == .authorized || status == .provisional || status == .ephemeral {
            UIApplication.shared.registerForRemoteNotifications()
        }
    }

    func refreshAuthorization() async {
        authorization = await UNUserNotificationCenter.current().notificationSettings().authorizationStatus
    }

    func didRegister(_ token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        guard hex != deviceToken else { return }
        deviceToken = hex
        changed()
    }

    var enabled: Bool {
        deviceToken != nil && (authorization == .authorized || authorization == .provisional || authorization == .ephemeral)
    }

    /// `push.register` params for one Mac, or nil while notifications are off.
    func registration(for sid: String) -> JSON? {
        guard enabled, let deviceToken else { return nil }
        return [
            "token": .string(deviceToken),
            "env": .string(Self.environment),
            "key": .string(PushKeys.keyCreating(for: sid).base64EncodedString()),
            "approvals": .bool(approvals),
            "finished": .bool(finished),
            "quietWhenMacActive": .bool(quietWhenMacActive),
        ]
    }

    /// Drop delivered banners the user has now seen in the app.
    func clearDelivered(conversationId: String? = nil, requestId: String? = nil, inboxId: String? = nil) {
        Task {
            let center = UNUserNotificationCenter.current()
            let ids = await center.deliveredNotifications().filter { n in
                let info = n.request.content.userInfo
                if let requestId { return info["requestId"] as? String == requestId }
                if let inboxId { return info["inboxId"] as? String == inboxId }
                if let conversationId { return info["conversationId"] as? String == conversationId }
                return false
            }.map(\.request.identifier)
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
        }
    }

    /// A local banner for an action that couldn't reach the Mac.
    func reportFailure(_ text: String, sid: String, conversationId: String) {
        let content = UNMutableNotificationContent()
        content.title = "Couldn't answer"
        content.body = text
        content.userInfo = ["sid": sid, "conversationId": conversationId]
        content.threadIdentifier = conversationId
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        MainActor.assumeIsolated { PushCenter.shared.registerCategories() }
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        MainActor.assumeIsolated { PushCenter.shared.didRegister(deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("push: registration failed: \(error.localizedDescription)")
    }

    /// In the foreground the live session already shows everything; only
    /// banner chats other than the one on screen.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification
    ) async -> UNNotificationPresentationOptions {
        let conv = notification.request.content.userInfo["conversationId"] as? String
        let visible = await MainActor.run { PushCenter.shared.visibleConversation?() }
        if let conv, conv == visible { return [] }
        return [.banner, .list, .sound]
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        guard let sid = info["sid"] as? String, let conv = info["conversationId"] as? String else { return }
        let push = await MainActor.run { PushCenter.shared }
        switch response.actionIdentifier {
        case PushCenter.allowAction, PushCenter.denyAction:
            guard let requestId = info["requestId"] as? String else { return }
            let allow = response.actionIdentifier == PushCenter.allowAction
            // Actions run with the app in the background; hold it awake
            // until the Mac has the answer.
            let task = await MainActor.run { UIApplication.shared.beginBackgroundTask(withName: "cetus.answer") }
            // A background launch: give the store a moment to come up.
            var waits = 0
            while waits < 20, await MainActor.run(body: { push.answer == nil }) {
                waits += 1
                try? await Task.sleep(for: .milliseconds(100))
            }
            let ok = await push.answer?(sid, conv, requestId, allow) ?? false
            await MainActor.run {
                if !ok { push.reportFailure("Open Cetus to answer — your Mac couldn't be reached.", sid: sid, conversationId: conv) }
                UIApplication.shared.endBackgroundTask(task)
            }
        case UNNotificationDismissActionIdentifier:
            break
        default:
            let inbox = info["inboxId"] as? String
            await MainActor.run { push.openChat(sid: sid, conversationId: conv, inboxId: inbox) }
        }
    }
}
