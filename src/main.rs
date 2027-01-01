#![forbid(unsafe_code)]

use clap::Parser;
use naturust::{Config, POINTS, Side, SwayModel};
use std::{
    error::Error,
    fs::File,
    io::{self, Read, Write},
    path::PathBuf,
    process::ExitCode,
};

const COLUMNS: [&str; 11] = [
    "t", "fx", "fy", "fz", "wx", "wy", "wz", "ax", "ay", "az", "p",
];

#[derive(Parser)]
#[command(
    version,
    about = "Convert thorax motion to 19 local displacements in millimetres."
)]
struct Args {
    /// CSV with t,fx,fy,fz,wx,wy,wz,ax,ay,az,p (use - for stdin)
    input: PathBuf,
    /// Output CSV (use - for stdout)
    #[arg(short, long, default_value = "-")]
    output: PathBuf,
    /// One side in mL (100, 200, 300, 400, 534.21, 635.07, 743.54, 859.93, 984.55)
    #[arg(long)]
    volume: f64,
    /// Support condition
    #[arg(long, default_value = "none", value_parser = naturust::CONDITIONS)]
    condition: String,
    /// L for left, R for right
    #[arg(long, default_value = "L")]
    side: Side,
    /// Softness from 1 to 2
    #[arg(long, default_value_t = 1.0)]
    softness: f64,
    /// Damping from 0.25 to 1
    #[arg(long, default_value_t = 1.0)]
    damping: f64,
    /// Required confirmation that the character is an adult
    #[arg(long)]
    adult: bool,
}

fn main() -> ExitCode {
    if let Err(error) = run(Args::parse()) {
        if error
            .downcast_ref::<io::Error>()
            .is_some_and(|e| e.kind() == io::ErrorKind::BrokenPipe)
        {
            return ExitCode::SUCCESS;
        }
        eprintln!("naturust: {error}");
        return ExitCode::from(2);
    }
    ExitCode::SUCCESS
}

fn run(args: Args) -> Result<(), Box<dyn Error>> {
    let config = Config {
        adult: args.adult,
        side: args.side,
        softness: args.softness,
        damping: args.damping,
    };
    let mut model = SwayModel::new(args.volume, &args.condition, config)?;
    let input: Box<dyn Read> = if args.input.as_os_str() == "-" {
        Box::new(io::stdin().lock())
    } else {
        Box::new(File::open(&args.input).map_err(|e| format!("{}: {e}", args.input.display()))?)
    };
    // Delay opening the output until all rows are valid. This also supports
    // rewriting a file in place and avoids partial stdout on a bad last row.
    let bytes = convert(input, &mut model)?;
    if args.output.as_os_str() == "-" {
        io::stdout().lock().write_all(&bytes)?;
    } else {
        std::fs::write(&args.output, bytes)
            .map_err(|e| format!("{}: {e}", args.output.display()))?;
    }
    Ok(())
}

fn convert(input: impl Read, model: &mut SwayModel) -> Result<Vec<u8>, Box<dyn Error>> {
    let mut reader = csv::ReaderBuilder::new()
        .trim(csv::Trim::All)
        .from_reader(input);
    let header = reader.headers()?;
    let mut indices = [0; 11];
    for (index, name) in indices.iter_mut().zip(COLUMNS) {
        let mut columns = header
            .iter()
            .enumerate()
            .filter(|(_, value)| *value == name);
        *index = columns
            .next()
            .ok_or_else(|| format!("missing column {name}. Expected {}", COLUMNS.join(",")))?
            .0;
        if columns.next().is_some() {
            return Err(format!("duplicate column {name}").into());
        }
    }
    let mut out = Vec::new();
    write!(out, "t")?;
    for name in POINTS {
        write!(out, ",{name}_x_mm,{name}_y_mm,{name}_z_mm")?;
    }
    writeln!(out)?;
    let mut previous = None;
    let mut count = 0;
    for (index, record) in reader.records().enumerate() {
        let record = record?;
        let line = record
            .position()
            .map_or(index as u64 + 2, csv::Position::line);
        let mut row = [0.0; 11];
        for (k, index) in indices.iter().enumerate() {
            row[k] = record[*index]
                .parse::<f64>()
                .map_err(|_| format!("line {line}: invalid number in {}", COLUMNS[k]))?;
            if !row[k].is_finite() {
                return Err(format!("line {line}: non-finite {}", COLUMNS[k]).into());
            }
        }
        let t = row[0];
        // The first input primes the model. Its interval is unused.
        let dt = previous.map_or(1.0 / 60.0, |last: f64| t - last);
        if dt <= 0.0 {
            return Err(format!("line {line}: time must increase").into());
        }
        let drive = std::array::from_fn(|i| row[i + 1]);
        let moved = model
            .step(dt, drive, row[10])
            .map_err(|e| format!("line {line}: {e}"))?;
        write!(out, "{}", time_field(t))?;
        for x in moved.as_slice() {
            write!(out, ",{:.6}", x * 1000.0)?;
        }
        writeln!(out)?;
        previous = Some(t);
        count += 1;
    }
    if count < 2 {
        return Err("the input needs at least two data rows".into());
    }
    Ok(out)
}

// Match the reference CLI's nine significant digits, including small times.
fn time_field(t: f64) -> String {
    let scientific = format!("{t:.8e}");
    let (fraction, power) = scientific.split_once('e').unwrap();
    let exponent = power.parse::<i32>().unwrap();
    if !(-4..9).contains(&exponent) {
        let fraction = fraction.trim_end_matches('0').trim_end_matches('.');
        return format!("{fraction}e{exponent:+03}");
    }
    let fixed = format!("{t:.digits$}", digits = (8 - exponent) as usize);
    if fixed.contains('.') {
        fixed
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_string()
    } else {
        fixed
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn timestamp_format() {
        for (t, field) in [
            (0.0, "0"),
            (1e-6, "1e-06"),
            (0.0001, "0.0001"),
            (1.0 / 60.0, "0.0166666667"),
            (123456780.0, "123456780"),
            (1.0e9, "1e+09"),
            (-1.5, "-1.5"),
        ] {
            assert_eq!(time_field(t), field);
        }
    }
}
