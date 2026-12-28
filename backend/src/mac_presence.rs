//! Is this Mac online, i.e. is its user around to see its banners?
//!
//! Used to keep the phone quiet meanwhile. "Online" means: the session isn't
//! locked, the main display isn't asleep, and there was keyboard/mouse/trackpad
//! input in the last [`ACTIVE_WINDOW_SECS`]. Reading or sitting in a call
//! counts; the window only catches a Mac left unlocked with its screen on. Read straight from the window server — no permission needed.

/// Without input for this long, an unlocked Mac counts as left alone.
pub const ACTIVE_WINDOW_SECS: f64 = 600.0;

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
                // No GUI session (e.g. fast-user-switched away): not online.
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

/// True while the user is around this Mac.
#[cfg(target_os = "macos")]
pub fn mac_online() -> bool {
    imp::idle_seconds() < ACTIVE_WINDOW_SECS && !imp::screen_locked() && !imp::display_asleep()
}

#[cfg(not(target_os = "macos"))]
pub fn mac_online() -> bool {
    false
}

/// Seconds since the last keyboard, mouse or trackpad input.
#[cfg(target_os = "macos")]
pub fn idle_seconds() -> f64 {
    imp::idle_seconds()
}

#[cfg(not(target_os = "macos"))]
pub fn idle_seconds() -> f64 {
    f64::INFINITY
}
