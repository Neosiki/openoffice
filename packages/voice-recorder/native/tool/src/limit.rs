//! An end to what a damaged or hostile file can make this process hold. A whole
//! day of any format stays far below it.

use std::alloc::{GlobalAlloc, Layout, System};
use std::io::Write;
use std::sync::atomic::{AtomicUsize, Ordering};

const MOST: usize = 256 << 20;

static HELD: AtomicUsize = AtomicUsize::new(0);

pub struct Limited;

fn take(bytes: usize) {
    if HELD
        .fetch_add(bytes, Ordering::Relaxed)
        .saturating_add(bytes)
        > MOST
    {
        // Nothing here may allocate, so the line is ready made.
        let line = b"{\"error\":\"memory\",\"message\":\"the sound asks for too much memory\"}\n";
        let _ = std::io::stderr().write_all(line);
        std::process::exit(super::Failure::Memory as i32);
    }
}

// SAFETY: every call goes to the system's allocator unchanged; only the sizes
// are counted on the way.
unsafe impl GlobalAlloc for Limited {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        take(layout.size());
        // SAFETY: the caller's promise is passed on.
        unsafe { System.alloc(layout) }
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        take(layout.size());
        // SAFETY: the caller's promise is passed on.
        unsafe { System.alloc_zeroed(layout) }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        HELD.fetch_sub(layout.size(), Ordering::Relaxed);
        // SAFETY: the caller's promise is passed on.
        unsafe { System.dealloc(ptr, layout) }
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        take(size);
        HELD.fetch_sub(layout.size(), Ordering::Relaxed);
        // SAFETY: the caller's promise is passed on.
        unsafe { System.realloc(ptr, layout, size) }
    }
}
