//! The browser supplies one RGBA frame at a time through a fixed-size upload
//! buffer. No network requests, codecs or image models are part of this ABI.
use naturust::{CONDITIONS, Config};
use naturust_film::{Camera, Film, MotionSource, Pose, Tracker};
use std::{cell::RefCell, ptr};

struct Studio {
    camera: Camera,
    tracker: Tracker,
    track: Vec<Pose>,
    film: Option<Film>,
    input: Vec<u8>,
    output: Vec<u8>,
}

thread_local! {
    static STUDIO:RefCell<Option<Studio>>=const{RefCell::new(None)};
}

#[unsafe(no_mangle)]
pub extern "C" fn film_start(
    width: usize,
    height: usize,
    span_mm: f64,
    u: f64,
    v: f64,
    adult: u32,
) -> bool {
    let camera = Camera {
        width,
        height,
        span_mm,
    };
    let Ok(n) = camera.byte_len() else {
        return false;
    };
    if adult != 1 || n > 4096 * 2160 * 4 {
        return false;
    }
    let Ok(tracker) = Tracker::new(camera, Pose::centered(u, v)) else {
        return false;
    };
    // Drop the old buffers before allocating the next pair. Invalid parameters
    // above leave the current clip and its exported pointers intact.
    STUDIO.set(None);
    STUDIO.set(Some(Studio {
        camera,
        tracker,
        track: Vec::new(),
        film: None,
        input: vec![0; n],
        output: vec![0; n],
    }));
    true
}

#[unsafe(no_mangle)]
pub extern "C" fn film_pixels(result: u32) -> *const u8 {
    STUDIO.with_borrow(|s| {
        let Some(s) = s else {
            return ptr::null();
        };
        match result {
            0 => s.input.as_ptr(),
            1 => s.output.as_ptr(),
            _ => ptr::null(),
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn film_observe() -> bool {
    STUDIO.with_borrow_mut(|s| {
        let Some(s) = s else {
            return false;
        };
        let Ok(pose) = s.tracker.observe(&s.input) else {
            return false;
        };
        s.track.push(pose);
        s.film = None;
        true
    })
}

// Reuse an existing track when replaying one of the bundled clips. Computing
// both the actual drive and the mesh still happens locally for every fit.
#[unsafe(no_mangle)]
pub extern "C" fn film_pose(u: f64, v: f64, scale: f64, roll: f64) -> bool {
    STUDIO.with_borrow_mut(|s| {
        let Some(s) = s else {
            return false;
        };
        let pose = Pose { u, v, scale, roll };
        if !pose.is_valid() {
            return false;
        }
        s.track.push(pose);
        s.film = None;
        true
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn film_fit(
    fps: f64,
    volume: f64,
    condition: usize,
    softness: f64,
    damping: f64,
) -> bool {
    fit(
        fps,
        volume,
        condition,
        softness,
        damping,
        MotionSource::Tracked,
    )
}

#[unsafe(no_mangle)]
pub extern "C" fn film_fit_motion(
    fps: f64,
    volume: f64,
    condition: usize,
    softness: f64,
    damping: f64,
    motion: usize,
    speed: f64,
) -> bool {
    super::CLIPS.with(|clips| {
        let Some(clip) = clips.get(motion) else {
            return false;
        };
        let source = MotionSource::Loop {
            samples: &clip.samples,
            dt: clip.dt,
            speed,
        };
        fit(fps, volume, condition, softness, damping, source)
    })
}

fn fit(
    fps: f64,
    volume: f64,
    condition: usize,
    softness: f64,
    damping: f64,
    source: MotionSource<'_>,
) -> bool {
    STUDIO.with_borrow_mut(|s| {
        let Some(s) = s else {
            return false;
        };
        let Some(&label) = CONDITIONS.get(condition) else {
            return false;
        };
        let config = Config {
            softness,
            damping,
            ..Config::adult()
        };
        let Ok(film) = Film::with_source(s.camera, &s.track, fps, volume, label, config, source)
        else {
            return false;
        };
        s.film = Some(film);
        true
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn film_render(index: usize, overlay: u32) -> bool {
    if overlay > 1 {
        return false;
    }
    STUDIO.with_borrow_mut(|s| {
        let Some(s) = s else {
            return false;
        };
        s.film.as_mut().is_some_and(|film| {
            film.render(index, &s.input, &mut s.output, overlay == 1)
                .is_ok()
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn film_tip(index: usize, side: usize, axis: usize) -> f64 {
    STUDIO.with_borrow(|s| {
        s.as_ref()
            .and_then(|s| s.film.as_ref())
            .and_then(|f| f.motion(index))
            .and_then(|pair| pair.get(side))
            .and_then(|points| points["N3"].get(axis))
            .copied()
            .unwrap_or(f64::NAN)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn film_clear() {
    STUDIO.set(None);
}
