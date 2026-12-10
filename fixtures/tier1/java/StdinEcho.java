import java.util.Scanner;
public class StdinEcho {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        String line = sc.hasNextLine() ? sc.nextLine().trim() : "";
        System.out.println("ECHO:" + line);
    }
}
