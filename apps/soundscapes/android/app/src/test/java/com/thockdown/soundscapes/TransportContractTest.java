package com.thockdown.soundscapes;

import static org.junit.Assert.assertTrue;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.Test;

/**
 * EVERY WAY INTO PLAYBACK GOES THROUGH THE TRANSPORT (Transport.request):
 * outside the sessions, their renderers, the output and the Transport itself,
 * a call that starts, stops, picks or switches what is heard (a session's
 * verb, or the output's halt, depth and press) must sit inside a
 * `Transport.request(...)` call, or in a method marked "Runs inside a
 * Transport request" because every caller of it is inside one. Each way in
 * that skipped one of the steps the Transport now owns (the halt gate,
 * collapsing a deep buffer on a press) was once a playback defect found on
 * the device. A line that changes a setting rather than what plays says so
 * on the comment line above it ("not a playback request").
 */
public class TransportContractTest {
    private static final Set<String> INSIDE = Set.of(
        "MusicSession.java", "SoundscapeSession.java", "MusicRenderer.java", "SoundscapeRenderer.java",
        "AudioOutput.java", "OutputLane.java", "Transport.java");
    private static final Pattern VERB = Pattern.compile(
        "\\b(session|music|soundscape|MusicSession\\.get\\([^()]*\\)|SoundscapeSession\\.get\\([^()]*\\))\\s*\\.\\s*"
        + "(play|start|pause|stop|choose|skip|jump|seek|setChannel|audition|endAudition|applySchedule|applyScheduleState"
        + "|applyScheduleEvents|editCatalog|editFromPlayback|recall|pickStage|nextStage|stepStage|configure|controlPlay|controlPause|controlSkip|controlStep"
        + "|controlPlayFrom|controlStop|setTimer)\\(");
    private static final Pattern OUTPUT = Pattern.compile("\\bAudioOutput\\.(setHalted|setBackground|interact)\\(");
    private static final Pattern REQUEST = Pattern.compile("Transport\\.request\\(");
    private static final Pattern METHOD = Pattern.compile(
        "^ {4}(?!(if|for|while|switch|else|catch|synchronized|try|do)\\b)[\\w<>\\[\\],.][\\w<>\\[\\], .]*\\b\\w+\\s*\\([^;]*\\)\\s*(throws [\\w., ]+)?\\s*\\{\\s*$");

    @Test
    public void everyWayInIsATransportRequest() throws IOException {
        List<String> offenders = new ArrayList<>();
        try (Stream<Path> files = Files.list(Paths.get("src/main/java/com/thockdown/soundscapes"))) {
            for (Path file : (Iterable<Path>) files::iterator) {
                String name = file.getFileName().toString();
                if (!INSIDE.contains(name)) scan(name, Files.readAllLines(file), offenders);
            }
        }
        assertTrue("a way into playback that is not a Transport request: " + offenders, offenders.isEmpty());
    }

    private static void scan(String name, List<String> lines, List<String> offenders) {
        boolean marked = false;
        boolean methodInside = false;
        boolean settingNext = false;
        int depth = 0;
        Deque<Integer> requests = new ArrayDeque<>();
        for (int number = 0; number < lines.size(); number += 1) {
            String line = lines.get(number);
            String code = line.trim();
            if (code.startsWith("*") || code.startsWith("//") || code.startsWith("/*")) {
                if (code.contains("Runs inside a Transport request")) marked = true;
                settingNext = code.toLowerCase(java.util.Locale.ROOT).contains("not a playback request");
                continue;
            }
            if (METHOD.matcher(line).matches()) {
                methodInside = marked;
                marked = false;
            }
            List<Integer> opens = new ArrayList<>();
            Matcher request = REQUEST.matcher(line);
            while (request.find()) opens.add(request.end() - 1);
            List<Integer> calls = new ArrayList<>();
            Matcher verb = VERB.matcher(line);
            while (verb.find()) calls.add(verb.start());
            Matcher output = OUTPUT.matcher(line);
            while (output.find()) calls.add(output.start());
            for (int at = 0; at < line.length(); at += 1) {
                if (calls.contains(at) && requests.isEmpty() && !methodInside && !settingNext) {
                    offenders.add(name + ":" + (number + 1) + ": " + code);
                }
                char character = line.charAt(at);
                if (character == '(') {
                    depth += 1;
                    if (opens.contains(at)) requests.push(depth);
                } else if (character == ')') {
                    if (!requests.isEmpty() && requests.peek() == depth) requests.pop();
                    depth -= 1;
                }
            }
            settingNext = false;
        }
    }
}
