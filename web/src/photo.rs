//! Scratch geometry for an optional still image. The engine never receives
//! image pixels, file metadata or the user's pose landmarks.
use super::PAIR;
use naturust_film::PhotoMesh;
use std::{cell::RefCell, ptr};

thread_local! {
    static PHOTO: RefCell<Option<PhotoMesh>> = const { RefCell::new(None) };
}

/// Return 49 × 41 writable visibility weights, valid until the next
/// prepare, clear or configure. Reacquire typed views after memory growth.
#[unsafe(no_mangle)]
pub extern "C" fn photo_prepare() -> *mut f32 {
    PAIR.with_borrow(|pair| {
        let Some(pair) = pair else {
            return ptr::null_mut();
        };
        let mut mesh = PhotoMesh::new(pair.models.each_ref().map(|model| model.rest()));
        let weights = mesh.coverage().as_mut_ptr();
        PHOTO.set(Some(mesh));
        weights
    })
}

/// Return eight floats per vertex, using the current frame and live contacts.
#[unsafe(no_mangle)]
pub extern "C" fn photo_project(pitch: f32, yaw: f32, strength: f32) -> *const f32 {
    if pitch.abs() > 1.5
        || yaw.abs() > 1.5
        || !pitch.is_finite()
        || !yaw.is_finite()
        || !(0.0..=2.0).contains(&strength)
    {
        return ptr::null();
    }
    PHOTO.with_borrow_mut(|slot| {
        PAIR.with_borrow(|pair| {
            let (Some(mesh), Some(pair)) = (slot, pair) else {
                return ptr::null();
            };
            mesh.project(&pair.moved, pitch, yaw, strength)
                .as_ptr()
                .cast()
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn photo_clear() {
    PHOTO.set(None);
}
