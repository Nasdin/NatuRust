//! Make a sparse control video from an exported 3D take. The host uses a
//! separate WASM instance so decoding a clip cannot invalidate live rig views.
use std::cell::RefCell;

const W: usize = 480;
const H: usize = 704;
const N: usize = W * H;
const LOW: u32 = 44 * 44;
const HIGH: u32 = 89 * 89;

// Preserve the boundary between similarly bright skin and blue satin. Taking
// the stronger gradient avoids doubling an edge visible in both channels.
type Pixel = [i16; 2];
struct Outline {
    rgba: Vec<u8>,
    image: Vec<Pixel>,
    scratch: Vec<Pixel>,
    magnitude: Vec<u32>,
    direction: Vec<u16>,
    queue: Vec<u32>,
}

impl Outline {
    fn new() -> Self {
        Self {
            rgba: vec![0; 4 * N],
            image: vec![[0; 2]; N],
            scratch: vec![[0; 2]; N],
            magnitude: vec![0; N],
            direction: vec![0; N],
            queue: Vec::with_capacity(N),
        }
    }

    fn draw(&mut self) {
        for (p, colour) in self
            .image
            .iter_mut()
            .zip(self.rgba.as_chunks::<4>().0.iter())
        {
            let [r, g, b] = [colour[0] as i16, colour[1] as i16, colour[2] as i16];
            *p = [(5 * r + 9 * g + 2 * b + 8) / 16, r - b];
        }
        // Separable binomial blur removes fine grain and codec noise. Every
        // later stage reads only the valid interior of the previous stage.
        blur::<1>(&self.image, &mut self.scratch);
        blur::<W>(&self.scratch, &mut self.image);
        for y in 4..H - 4 {
            for i in y * W + 4..(y + 1) * W - 4 {
                let a = gradient::<0>(&self.image, i);
                let b = gradient::<1>(&self.image, i);
                let (power, dx, dy) = if a.0 >= b.0 { a } else { b };
                self.magnitude[i] = power;
                self.direction[i] = if dy.abs() * 5 <= dx.abs() * 2 {
                    1
                } else if dx.abs() * 5 <= dy.abs() * 2 {
                    W
                } else if dx.signum() == dy.signum() {
                    W + 1
                } else {
                    W - 1
                } as u16;
            }
        }
        // Thin broad transitions to a single ridge. Retain a weak section
        // only if it connects to a confident boundary in this same frame.
        self.rgba.fill(0);
        self.queue.clear();
        for y in 5..H - 5 {
            for i in y * W + 5..(y + 1) * W - 5 {
                let m = self.magnitude[i];
                if m < LOW {
                    continue;
                }
                let d = self.direction[i] as usize;
                if m <= self.magnitude[i - d] || m < self.magnitude[i + d] {
                    continue;
                }
                // Suppress shadow lines within warm surfaces without erasing
                // the contour where skin meets a different material.
                let inside = self.image[i - 2 * d][1].min(self.image[i + 2 * d][1]) > 12;
                let factor = if inside { 2 } else { 1 };
                if m < factor * LOW {
                    continue;
                }
                if m >= factor * HIGH {
                    self.queue.push(i as u32);
                    self.rgba[i * 4] = 255;
                } else {
                    self.rgba[i * 4] = 1;
                }
            }
        }
        while let Some(pos) = self.queue.pop() {
            let i = pos as usize;
            // Interpolate the ridge along its normal so edges do not pop as
            // they cross pixel boundaries. Channel one stores only coverage.
            let d = self.direction[i] as usize;
            let [l, m, r] = [i - d, i, i + d].map(|j| self.magnitude[j]);
            // A ridge is strictly higher than the preceding sample.
            let bias = l.abs_diff(r) * 128 / (2 * m - l - r);
            let [near, far] = if l > r {
                [i - d, i + d]
            } else {
                [i + d, i - d]
            };
            for (j, alpha) in [
                (i, 255 - bias / 2),
                (near, 48 + bias),
                (far, 48 - 3 * bias / 8),
            ] {
                self.rgba[4 * j + 1] = self.rgba[4 * j + 1].max(alpha as u8);
            }
            for j in [
                i - W - 1,
                i - W,
                i - W + 1,
                i - 1,
                i + 1,
                i + W - 1,
                i + W,
                i + W + 1,
            ] {
                if self.rgba[4 * j] == 1 {
                    self.rgba[4 * j] = 255;
                    self.queue.push(j as u32);
                }
            }
        }
        for p in self.rgba.as_chunks_mut::<4>().0.iter_mut() {
            let value = p[1];
            p.copy_from_slice(&[value, value, value, 255]);
        }
    }
}

fn blur<const D: usize>(input: &[Pixel], output: &mut [Pixel]) {
    for i in 3 * D..N - 3 * D {
        for c in 0..2 {
            output[i][c] = (input[i - 3 * D][c]
                + input[i + 3 * D][c]
                + 6 * (input[i - 2 * D][c] + input[i + 2 * D][c])
                + 15 * (input[i - D][c] + input[i + D][c])
                + 20 * input[i][c])
                >> 6;
        }
    }
}

fn gradient<const C: usize>(p: &[Pixel], i: usize) -> (u32, i16, i16) {
    let diag1 = p[i + W + 1][C] - p[i - W - 1][C];
    let diag2 = p[i + W - 1][C] - p[i - W + 1][C];
    let dx = diag1 - diag2 + 2 * (p[i + 1][C] - p[i - 1][C]);
    let dy = diag1 + diag2 + 2 * (p[i + W][C] - p[i - W][C]);
    ((i32::from(dx).pow(2) + i32::from(dy).pow(2)) as u32, dx, dy)
}

thread_local! {
    static CONTROL: RefCell<Outline> = RefCell::new(Outline::new());
}

/// Writable 480 × 704 RGBA8 buffer, valid throughout one export.
#[unsafe(no_mangle)]
pub extern "C" fn outline_buffer() -> *mut u8 {
    CONTROL.with_borrow_mut(|state| state.rgba.as_mut_ptr())
}

/// Replace the input with an opaque, antialiased greyscale outline.
#[unsafe(no_mangle)]
pub extern "C" fn outline_frame() {
    CONTROL.with_borrow_mut(Outline::draw);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_colour_at_equal_brightness_without_afterimages() {
        let mut field = Outline::new();
        // Both colours have luma 120 with the integer weights above.
        for (i, p) in field.rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
            p.copy_from_slice(if i % W < 240 {
                &[144, 120, 60, 255]
            } else {
                &[96, 120, 180, 255]
            });
        }
        field.draw();
        let row = &field.rgba[100 * W * 4..101 * W * 4];
        let xs: Vec<_> = row
            .as_chunks::<4>()
            .0
            .iter()
            .enumerate()
            .filter_map(|(x, p)| (p[0] > 180).then_some(x))
            .collect();
        assert_eq!(xs.len(), 1);
        assert!((239..=240).contains(&xs[0]));
        field.rgba.fill(152);
        field.draw();
        assert!(
            field
                .rgba
                .as_chunks::<4>()
                .0
                .iter()
                .all(|p| *p == [0, 0, 0, 255])
        );
    }

    #[test]
    fn vertical_gradient_does_not_wrap_at_the_canvas_edge() {
        let mut field = Outline::new();
        field.rgba[4 * W * 200..].fill(255);
        field.draw();
        let count = field
            .rgba
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|p| p[0] > 180)
            .count();
        assert_eq!(count, W - 10);
    }
}
