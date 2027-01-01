/// Fitted volumes in millilitres per side. Intermediate values have no fit.
pub const VOLUMES_ML: [f64; 9] = [
    100.0, 200.0, 300.0, 400.0, 534.21, 635.07, 743.54, 859.93, 984.55,
];
/// Fitted support conditions, in dataset order.
pub const CONDITIONS: [&str; 4] = ["none", "bra", "sports", "bikini"];
/// Surface labels, also the order used for CSV and flat arrays.
pub const POINTS: [&str; 19] = [
    "T1", "T2", "U1", "U2", "U3", "U4", "U5", "M1", "M2", "M3", "M4", "M5", "N1", "N2", "N3", "N4",
    "N5", "B2", "B3",
];
