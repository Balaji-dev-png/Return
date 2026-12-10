#include <iostream>
#include <string>
int main() {
    std::string line;
    std::getline(std::cin, line);
    if (!line.empty() && line.back() == '\r') line.pop_back();
    std::cout << "ECHO:" << line << "\n";
    return 0;
}
