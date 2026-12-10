#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    return_ui_lib::apply_pre_init_platform_hooks();
    return_ui_lib::run();
}
