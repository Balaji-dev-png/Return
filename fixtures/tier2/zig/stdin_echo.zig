const std = @import("std");
pub fn main() !void {
    var buf: [256]u8 = undefined;
    const n = try std.io.getStdIn().read(&buf);
    const trimmed = std.mem.trim(u8, buf[0..n], " \r\n\t");
    try std.io.getStdOut().writer().print("ECHO:{s}\n", .{trimmed});
}
