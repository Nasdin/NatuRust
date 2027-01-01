use crate::{CONDITIONS, VOLUMES_ML, Vec3};

pub(crate) type Modes = [f64; 5];
pub(crate) type Matrix = [Modes; 5];

#[derive(Clone, Copy)]
pub(crate) struct Strap {
    pub direction: Modes,
    pub slack: f64,
    pub damping: f64,
}

pub(crate) struct Point {
    pub rest: Vec3,
    pub limit: f64,
    pub weights: [[f64; 31]; 3],
}

pub(crate) struct Extra {
    pub tau: Vec3,
    pub level: f64,
    pub arm_weight: f64,
    pub memory_weights: [[f64; 26]; 57],
    pub state_weights: [[f64; 28]; 57],
    pub vertical: [f64; 19],
    pub vertical_level: f64,
    pub vertical_soften: f64,
}

pub(crate) struct Fit {
    pub center: Vec3,
    pub force: [Vec3; 5],
    pub spin: [Vec3; 5],
    pub spin_squared: [[f64; 6]; 5],
    pub arm: Modes,
    pub stiffness: Matrix,
    pub damping: Matrix,
    pub corner: f64,
    pub straps: [Strap; 12],
    pub stop_radius: f64,
    pub stop_stiffness: f64,
    pub short: bool,
    pub bend_limit: f64,
    pub points: [Point; 19],
    pub cap_mm: f64,
    pub weights: [[f64; 196]; 57],
    pub extra: Option<&'static Extra>,
}

include!(concat!(env!("OUT_DIR"), "/fits.rs"));

pub(crate) fn lookup(
    volume: f64,
    condition: &str,
) -> Result<(&'static Fit, &'static str), crate::Error> {
    let condition = match condition {
        "なし" => "none",
        "ブラ" => "bra",
        "スポブラ" => "sports",
        "ビキニ" => "bikini",
        other => other,
    };
    let i = VOLUMES_ML
        .iter()
        .position(|v| *v == volume)
        .ok_or(crate::Error::Volume)?;
    let j = CONDITIONS
        .iter()
        .position(|c| *c == condition)
        .ok_or(crate::Error::Condition)?;
    Ok((&FITS[i][j], CONDITIONS[j]))
}
