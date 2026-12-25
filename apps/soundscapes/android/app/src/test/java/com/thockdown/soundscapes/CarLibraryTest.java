package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import java.util.ArrayList;
import java.util.List;
import static org.junit.Assert.*;

public class CarLibraryTest {
    private static final String CATALOG = "{sets:[{slot:11},{slot:12}],activeSetIds:[11],filter:{enabled:true,query:'old'},songs:["
        + "{setIds:[11],artist:'A',album:'Two',filePath:'content://music/tree/id/document/primary%3AMusic%2FRock%2FA%2FTwo%2Fx.mp3'},"
        + "{setIds:[11],artist:'A',album:'One',filePath:'Music/Rock/A/One/y.mp3'},"
        + "{setIds:[11],artist:'B',album:'One',filePath:'Music/Jazz/B/One/z.mp3'},"
        + "{setIds:[12],artist:'C',album:'One',filePath:'Music/Jazz/C/One/w.mp3'}]}";

    private List<String> labels(List<CarLibrary.Row> rows) {
        List<String> result = new ArrayList<>();
        for (CarLibrary.Row row : rows) result.add(row.label);
        return result;
    }

    @Test public void albumCoversUseOnlyTheirOwnArtistAndActiveSets() throws Exception {
        String catalog = CATALOG.replace("artist:'C'", "artist:'A'").replace("Music/Jazz/C/One/w.mp3", "other.mp3");
        List<CarLibrary.Row> rows = new CarLibrary(new JSONObject(catalog)).artists();
        assertTrue(rows.get(0).tracks.isEmpty());
        assertEquals("[Music/Rock/A/One/y.mp3]", rows.get(1).tracks.toString());
        assertEquals("[Music/Jazz/B/One/z.mp3]", rows.get(4).tracks.toString());
        rows = new CarLibrary(new CarLibrary(new JSONObject(catalog)).select("set:all")).artists();
        assertEquals("[Music/Rock/A/One/y.mp3, other.mp3]", rows.get(1).tracks.toString());
    }

    @Test public void artistAndAlbumRowsRespectBaseSets() throws Exception {
        JSONObject source = new JSONObject(CATALOG);
        CarLibrary library = new CarLibrary(source);
        assertEquals("[A, A, A, B, B]", labels(library.artists()).toString());
        List<String> subtitles = new ArrayList<>();
        for (CarLibrary.Row row : library.artists()) subtitles.add(row.subtitle);
        assertEquals("[All songs, One, Two, All songs, One]", subtitles.toString());
        assertNotEquals(library.artists().get(1).id, library.artists().get(4).id);
        JSONObject album = library.select(library.artists().get(1).id);
        assertEquals("One", album.getJSONArray("libraryChoice").getString(2));
        assertFalse(album.getJSONObject("filter").getBoolean("enabled"));
        assertEquals("a row picked changed the catalog it was read from", new JSONObject(CATALOG).toString(), source.toString());
        assertEquals(5, new CarLibrary(album).artists().size());
        JSONObject other = new CarLibrary(album).select("set:12");
        assertFalse(other.has("libraryChoice"));
        assertEquals("[C, C]", labels(new CarLibrary(other).artists()).toString());
        assertNull(new CarLibrary(other).select(library.artists().get(0).id));
        JSONObject all = new CarLibrary(other).select("set:all");
        assertEquals(7, new CarLibrary(all).artists().size());
    }

    @Test public void commonContainerWithLooseTracksIsStillHidden() throws Exception {
        CarLibrary library = new CarLibrary(new JSONObject(CATALOG.replace("Music/Jazz/B/One/z.mp3", "Music/z.mp3")));
        assertEquals("[Rock, .../A, .../.../One, .../.../Two]", labels(library.folders()).toString());
    }

    @Test public void folderCoversPreferLocalTracksThenChildrenWithinSelectedSets() throws Exception {
        String catalog = CATALOG.replace("Music/Jazz/B/One/z.mp3", "Music/Rock/local.mp3")
            .replace("Music/Jazz/C/One/w.mp3", "Music/Rock/excluded.mp3");
        List<CarLibrary.Row> rows = new CarLibrary(new JSONObject(catalog)).folders();
        assertEquals("Rock", rows.get(0).label);
        assertEquals(3, rows.get(0).tracks.size());
        assertEquals("Music/Rock/local.mp3", rows.get(0).tracks.get(0));
        assertEquals("Music/Rock/A/One/y.mp3", rows.get(0).tracks.get(1));
        assertEquals(rows.get(0).tracks.subList(1, 3), rows.get(1).tracks);
        assertEquals(1, rows.get(2).tracks.size());
        assertTrue(rows.get(3).tracks.get(0).endsWith("Two%2Fx.mp3"));
    }

    @Test public void flattenedFoldersKeepTheirFullIdentity() throws Exception {
        CarLibrary library = new CarLibrary(new JSONObject(CATALOG));
        List<CarLibrary.Row> rows = library.folders();
        assertEquals("[Jazz, .../B, .../.../One, Rock, .../A, .../.../One, .../.../Two]", labels(rows).toString());
        assertNotEquals(rows.get(2).id, rows.get(5).id);
        JSONObject selected = library.select(rows.get(4).id);
        assertEquals("Music/Rock/A", selected.getJSONArray("libraryChoice").getString(1));
        assertEquals("folder", selected.getString("playMode"));
    }
}
