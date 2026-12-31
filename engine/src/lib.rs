//! Upstream's C API, plus the two functions JavaScript needs to pass data into WebAssembly memory.

use std::alloc::{alloc, dealloc, Layout};

pub use tinytranslate::*;

/// Strong enough for every type and SIMD load the engine reads from a buffer.
const ALIGN: usize = 16;

fn layout(size: usize) -> Option<Layout> {
    Layout::from_size_align(size.max(1), ALIGN).ok()
}

/// Returns null when there is no memory left.
#[no_mangle]
pub extern "C" fn buffer_alloc(size: usize) -> *mut u8 {
    // SAFETY: the layout is never empty.
    layout(size).map_or(std::ptr::null_mut(), |layout| unsafe { alloc(layout) })
}

/// # Safety
/// `buffer` must come from `buffer_alloc(size)` with the same `size`, and must not be used afterwards.
#[no_mangle]
pub unsafe extern "C" fn buffer_free(buffer: *mut u8, size: usize) {
    if let (false, Some(layout)) = (buffer.is_null(), layout(size)) {
        // SAFETY: promised by the caller.
        unsafe { dealloc(buffer, layout) }
    }
}

/// The control bits for a regional or script variant of the target language, such as `en-GB`.
/// Upstream's C API has no function for this.
///
/// # Safety
/// `locale` must point to `length` readable bytes.
#[no_mangle]
pub unsafe extern "C" fn locale_control(locale: *const u8, length: usize) -> u32 {
    // SAFETY: promised by the caller.
    let bytes = unsafe { std::slice::from_raw_parts(locale, length) };
    std::str::from_utf8(bytes).map_or(0, |locale| ctrl_mask_for_locale(locale).into())
}
