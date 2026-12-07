package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.Test;

/**
 * ENTER FROM SILENCE has ONE way in (OutputLane.enter). Holding a lane
 * silent for an entry is the output's own business (its cut), so no session
 * or renderer may call `holdSilent` and so assemble an entry of its own: each
 * such assembly was once a different door through which the audio queued
 * before a silence was heard after it (docs/fades.md, "Starting from silence").
 */
public class EntryContractTest {
    @Test
    public void onlyTheOutputHoldsALaneSilent() throws IOException {
        Path sources = Paths.get("src/main/java/com/thockdown/soundscapes");
        List<String> offenders = new ArrayList<>();
        try (Stream<Path> files = Files.list(sources)) {
            for (Path file : (Iterable<Path>) files::iterator) {
                String name = file.getFileName().toString();
                if (name.equals("OutputLane.java") || name.equals("AudioOutput.java") || name.equals("LaneFade.java")) continue;
                for (String line : Files.readAllLines(file)) {
                    String code = line.trim();
                    if (code.startsWith("*") || code.startsWith("//") || code.startsWith("/*")) continue;
                    if (code.contains(".holdSilent(")) offenders.add(name + ": " + code);
                }
            }
        }
        assertTrue("an entry from silence assembled outside OutputLane.enter: " + offenders, offenders.isEmpty());
    }
}
