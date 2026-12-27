import UserNotifications

/// Replaces the relay's generic alert with the text the Mac sealed for this
/// phone (see PushKeys). When it can't be opened — this Mac was forgotten,
/// say — the generic alert shows as is.
final class NotificationService: UNNotificationServiceExtension {
    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        let info = request.content.userInfo
        guard let content = request.content.mutableCopy() as? UNMutableNotificationContent,
              let sid = info["sid"] as? String,
              let e = info["e"] as? String,
              let notice = PushKeys.open(sid: sid, sealed: e)
        else {
            contentHandler(request.content)
            return
        }
        content.title = notice.title
        content.body = notice.body
        content.threadIdentifier = notice.conversationId
        var user = info
        user["e"] = nil
        user["sid"] = notice.sid
        user["conversationId"] = notice.conversationId
        if let r = notice.requestId { user["requestId"] = r }
        if let i = notice.inboxId { user["inboxId"] = i }
        content.userInfo = user
        contentHandler(content)
    }
}
