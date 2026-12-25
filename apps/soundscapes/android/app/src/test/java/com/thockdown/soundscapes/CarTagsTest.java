package com.thockdown.soundscapes;

import org.json.JSONObject;
import org.junit.Test;
import java.util.ArrayList;
import java.util.List;
import static org.junit.Assert.*;

public class CarTagsTest {
    private static final String CATALOG = "{sets:[{slot:1},{slot:2}],activeSetIds:[1],filter:{enabled:false},songs:["
        + "{setIds:[1],artist:'A',album:'One',filePath:'Music/A/one.mp3',embeddedTags:{genre:['Rock'],mood:['Calm'],grouping:['Live'],subgenre:['Indie']},customTags:['Road']},"
        + "{setIds:[1],artist:'B',album:'Two',filePath:'Music/AB/two.mp3',embeddedTags:{genre:['rock'],mood:['Fast']},customTags:['Calm']},"
        + "{setIds:[1],artist:'C',filePath:'Music/C/c.mp3',embeddedTags:{genre:['Jazz']}},"
        + "{setIds:[2],artist:'A',filePath:'Music/A/other.mp3',embeddedTags:{genre:['Other']}}]}";

    private List<String> ids(CarTags tags) {
        List<String> ids = new ArrayList<>();
        for (CarTags.Row row : tags.rows()) ids.add(row.id);
        return ids;
    }

    @Test public void tagSubmenusHaveDistinctRoutesAndAlphabeticalPoolChoices() throws Exception {
        assertEquals("[GENRE, SUBGENRE, GROUPING, PERSONAL]", CarTags.MENUS.toString());
        for (CarTags.Kind kind : CarTags.MENUS) {
            assertEquals(kind, CarTags.menuKind(CarTags.menuId(kind)));
        }
        assertNull(CarTags.menuKind("tag:genre:rock"));
        CarTags all = new CarTags(new JSONObject(CATALOG));
        List<CarTags.Row> genres = all.choices(CarTags.Kind.GENRE);
        assertEquals(2, genres.size());
        assertEquals("Jazz", genres.get(0).name);
        assertEquals("Rock", genres.get(1).name);
        assertEquals("Indie", all.choices(CarTags.Kind.SUBGENRE).get(0).name);
        assertEquals("Live", all.choices(CarTags.Kind.GROUPING).get(0).name);
        CarTags jazz = new CarTags(all.select(genres.get(0).id));
        assertTrue(jazz.choices(CarTags.Kind.GENRE).isEmpty());
        assertTrue(jazz.choices(CarTags.Kind.PERSONAL).isEmpty());
        assertEquals("Jazz", jazz.clearLabel());
        CarTags cleared = new CarTags(jazz.select(CarTags.CLEAR));
        CarTags rock = new CarTags(cleared.select(genres.get(1).id));
        CarTags road = new CarTags(rock.select(rock.choices(CarTags.Kind.PERSONAL).get(1).id));
        assertEquals("Rock | Road", road.clearLabel());
    }

    @Test public void choicesAreGroupedDeduplicatedAndNarrowed() throws Exception {
        CarTags all = new CarTags(new JSONObject(CATALOG));
        assertEquals("[tag:genre:jazz, tag:genre:rock, tag:subgenre:indie, tag:mood:calm, tag:mood:fast, tag:grouping:live, tag:soundkeeper:calm, tag:soundkeeper:road]", ids(all).toString());
        assertNull(all.clearLabel());
        CarTags rock = new CarTags(all.select("tag:genre:rock"));
        assertEquals("Rock", rock.clearLabel());
        assertFalse(ids(rock).contains("tag:genre:jazz"));
        assertNull(rock.select("tag:genre:rock"));
        CarTags calm = new CarTags(rock.select("tag:mood:calm"));
        assertEquals("[tag:subgenre:indie, tag:grouping:live, tag:soundkeeper:road]", ids(calm).toString());
        assertEquals("Rock | Calm", calm.clearLabel());
        assertNull(calm.select("tag:soundkeeper:calm"));
        CarTags cleared = new CarTags(calm.select(CarTags.CLEAR));
        assertNull(cleared.clearLabel());
        assertEquals(ids(all), ids(cleared));
    }

    @Test public void scopesAndSnapshotsSurviveClearing() throws Exception {
        CarLibrary library = new CarLibrary(new JSONObject(CATALOG));
        JSONObject folder = library.select(library.folders().get(0).id);
        CarTags tags = new CarTags(folder);
        assertFalse(ids(tags).contains("tag:mood:fast"));
        JSONObject selected = tags.select("tag:soundkeeper:road");
        JSONObject snapshot = ListeningPresets.snapshot(selected, "neutral", "sea", 50, 20, true, true);
        JSONObject cleared = new CarTags(selected).select(CarTags.CLEAR);
        assertEquals("Music/A", cleared.getJSONArray("libraryChoice").getString(1));
        assertFalse(cleared.has("tagFilters"));
        cleared = new JSONObject(CatalogDocument.of(cleared.toString()).select(ListeningPresets.selection(snapshot)).text());
        assertEquals("Road", cleared.getJSONArray("tagFilters").getJSONObject(0).getString("name"));
        assertFalse(new CarLibrary(cleared).select("set:2").has("tagFilters"));
    }

    @Test public void phoneSearchAndEmptySelectionAreRespected() throws Exception {
        CarTags search = new CarTags(new JSONObject(CATALOG.replace("enabled:false", "enabled:true,query:'$B'")));
        assertEquals("[tag:genre:rock, tag:mood:fast, tag:soundkeeper:calm]", ids(search).toString());
        assertTrue(new CarTags(new JSONObject(CATALOG.replace("activeSetIds:[1]", "activeSetIds:[]"))).rows().isEmpty());
    }
}
