my $line = <STDIN>;
$line =~ s/\r?\n$//;
print "ECHO:$line\n";
