use std::io::{self, Read};
fn main() {
    let mut buf = String::new();
    let _ = io::stdin().read_to_string(&mut buf);
    println!("ECHO:{}", buf.trim());
}
