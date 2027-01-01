//! The fit uses 49 nonlinear input features at four different time scales.
//! Their order is part of the coefficient file format.
use crate::{
    Drive, GRAVITY,
    math::{lag, saturate},
};

type Features = [f64; 49];

#[derive(Clone, Copy)]
pub(crate) struct History {
    last: Features,
    single: [Features; 3],
    cascade: [Features; 3],
}

impl History {
    pub fn update(history: &mut Option<Self>, dt: f64, drive: Drive, arm: f64) -> [f64; 196] {
        let f = features(drive, arm);
        let state = if let Some(state) = history {
            for (stage, tau) in state.single.iter_mut().zip([0.018, 0.075, 0.240]) {
                *stage = lag(stage, &state.last, &f, dt, tau);
            }
            // A cascaded stage sees the previous stage's old AND new values.
            let (mut before, mut now) = (state.last, f);
            for stage in &mut state.cascade {
                now = lag(stage, &before, &now, dt, 0.030);
                before = *stage;
                *stage = now;
            }
            state.last = f;
            state
        } else {
            history.insert(Self {
                last: f,
                single: [f; 3],
                cascade: [f; 3],
            })
        };
        let mut result = [0.0; 196];
        result[..147].copy_from_slice(state.single.as_flattened());
        result[147..].copy_from_slice(&state.cascade[2]);
        result
    }
}

#[rustfmt::skip]
fn features(d: Drive, p: f64) -> Features {
    let [a,b,c] = [d[0], d[1] + GRAVITY, d[2]].map(|t| saturate(t / 5.0));
    let [u,v,w] = [d[3], d[4], d[5]].map(|t| saturate(t / 2.5));
    let [x,y,z] = [d[6], d[7], d[8]].map(|t| saturate(t / 25.0));
    [
        a, b, c, p, p*p.abs(), p*p, b*b.abs(), a*a, c*c, b*p, u, v, w, x, y, z,
        v*v, v*w, u*v, u*u, w*w, y*y, y*v, v*p, y*p, u*p, w*p,
        v*a, v*b, v*c, y*a, y*b, y*c, v.abs()*v, y.abs()*y, y*z, v*z, y*w, x*v,
        v*v*v, v*v*y, y*y*v, b*b, b*c, a*c, a*b, p*a, p*c, p*y*y,
    ]
}
