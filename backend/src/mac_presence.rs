//! Is the user sitting at this Mac right now?
//!
//! Used to hold phone pushes while the desktop is in use (the Mac already
//! shows the banner). "At the Mac" means: keyboard/mouse/trackpad input in the
//! last [`ACTIVE_WINDOW_SECS`], the session isn't locked and the main display
//! isn't asleep. Read straight from the window server — no permission needed.

/// Input more recent than this counts as "at the Mac".
pub const ACTIVE_WINDOW_SECS: f64 = 120.0;

#[cfg(target_os = "macos")]
mod imp {
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::boolean::CFBoolean;
    use core_foundation::dictionary::{CFDictionary, CFDictionaryRef};
    use core_foundation::string::CFString;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(state_id: u32, event_type: u32) -> f64;
        fn CGSessionCopyCurrentDictionary() -> CFDictionaryRef;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayIsAsleep(display: u32) -> u32;
    }

    // kCGEventSourceStateCombinedSessionState / kCGAnyInputEventType.
    const COMBINED_SESSION_STATE: u32 = 0;
    const ANY_INPUT_EVENT: u32 = !0;

    pub fn idle_seconds() -> f64 {
        unsafe { CGEventSourceSecondsSinceLastEventType(COMBINED_SESSION_STATE, ANY_INPUT_EVENT) }
    }

    pub fn screen_locked() -> bool {
        unsafe {
            let raw = CGSessionCopyCurrentDictionary();
            if raw.is_null() {
                // No GUI session (e.g. fast-user-switched away): not at the Mac.
                return true;
            }
            let dict: CFDictionary<CFString, CFType> = CFDictionary::wrap_under_create_rule(raw);
            dict.find(CFString::from_static_string("CGSSessionScreenIsLocked"))
                .and_then(|v| v.downcast::<CFBoolean>())
                .map(bool::from)
                .unwrap_or(false)
        }
    }

    pub fn display_asleep() -> bool {
        unsafe { CGDisplayIsAsleep(CGMainDisplayID()) != 0 }
    }
}

/// True when the user is actively using this Mac.
#[cfg(target_os = "macos")]
pub fn user_at_mac() -> bool {
    imp::idle_seconds() < ACTIVE_WINDOW_SECS && !imp::screen_locked() && !imp::display_asleep()
}

#[cfg(not(target_os = "macos"))]
pub fn user_at_mac() -> bool {
    false
}
