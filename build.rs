//! Compile the original JSON fits into read-only Rust arrays. Each array's
//! shape is checked by rustc. The simulator never opens files or parses JSON.
#[path = "src/catalog.rs"]
mod catalog;

use catalog::{CONDITIONS, POINTS, VOLUMES_ML};
use serde_json::Value;
use std::{
    env, fs,
    io::{BufWriter, Write},
    path::PathBuf,
};

fn main() -> std::io::Result<()> {
    println!("cargo:rerun-if-changed=data");
    println!("cargo:rerun-if-changed=src/catalog.rs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("fits.rs");
    let mut file = BufWriter::new(fs::File::create(out)?);
    writeln!(
        file,
        "static FITS: [[Fit; CONDITIONS.len()]; VOLUMES_ML.len()] = ["
    )?;
    for volume in VOLUMES_ML {
        writeln!(file, "[")?;
        for condition in CONDITIONS {
            let path = format!("data/{volume}_{condition}.json");
            let json = fs::read(&path)?;
            let fit: Value =
                serde_json::from_slice(&json).unwrap_or_else(|e| panic!("{path}: {e}"));
            assert_eq!(fit["volume_ml"], volume, "{path}");
            assert_eq!(fit["condition"], condition, "{path}");
            write_fit(&mut file, &fit)?;
        }
        writeln!(file, "],")?;
    }
    writeln!(file, "];")?;
    file.flush()
}

// Only numbers and nested arrays of numbers enter the generated source.
// JSON float literals have the same syntax in Rust.
fn fields(out: &mut impl Write, data: &Value, names: &[&str]) -> std::io::Result<()> {
    for &name in names {
        let value = &data[name];
        assert!(value.is_number() || value.is_array(), "missing {name}");
        writeln!(out, "{name}: {value},")?;
    }
    Ok(())
}

fn write_fit(out: &mut impl Write, fit: &Value) -> std::io::Result<()> {
    let dynamics = &fit["dynamics"];
    let readout = &fit["readout"];
    let short = fit["volume_ml"] == 743.54;
    writeln!(out, "Fit {{ short: {short},")?;
    fields(
        out,
        dynamics,
        &[
            "center",
            "force",
            "spin",
            "spin_squared",
            "arm",
            "stiffness",
            "damping",
            "corner",
        ],
    )?;
    writeln!(
        out,
        "stop_radius: {}, stop_stiffness: {}, straps: [",
        dynamics["stop"]["radius"], dynamics["stop"]["stiffness"]
    )?;
    for strap in dynamics["straps"].as_array().unwrap() {
        writeln!(out, "Strap {{")?;
        fields(out, strap, &["direction", "slack", "damping"])?;
        writeln!(out, "}},")?;
    }
    writeln!(out, "],")?;
    fields(out, readout, &["bend_limit"])?;
    writeln!(out, "points: [")?;
    for name in POINTS {
        let mut point = readout["points"][name].clone();
        if short {
            // The 743.54 mL fit omits ten velocity, force and arm terms.
            for axis in point["weights"].as_array_mut().unwrap() {
                let weights = axis.as_array_mut().unwrap();
                assert_eq!(weights.len(), 21);
                weights.resize(31, 0.0.into());
            }
        }
        writeln!(out, "Point {{")?;
        fields(out, &point, &["rest", "limit", "weights"])?;
        writeln!(out, "}},")?;
    }
    writeln!(out, "],")?;
    fields(out, &fit["history"], &["cap_mm", "weights"])?;
    if let Some(extra) = fit.get("readout400") {
        assert_eq!(extra["kind"], 1);
        writeln!(out, "extra: Some(&Extra {{")?;
        fields(out, &extra["memory"], &["tau", "level", "arm_weight"])?;
        fields(
            out,
            extra,
            &[
                "memory_weights",
                "vertical",
                "vertical_level",
                "state_weights",
                "vertical_soften",
            ],
        )?;
        writeln!(out, "}}),")?;
    } else {
        writeln!(out, "extra: None,")?;
    }
    writeln!(out, "}},")
}
