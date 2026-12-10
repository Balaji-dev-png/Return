import "dart:io";
void main() {
  final line = (stdin.readLineSync() ?? "").trim();
  print("ECHO:$line");
}
