package com.thockdown.soundscapes;

import static org.junit.Assert.assertEquals;

import java.util.Arrays;
import java.util.Collections;
import org.junit.Test;

/** What a picked folder or file is held for (DocumentGrants.Uses). */
public class DocumentGrantsTest {
    private static final String FOLDER = "content://documents/tree/primary%3ANotes";

    @Test
    public void aSourceFromBeforeTheRecordIsMusics() {
        assertEquals(Collections.singletonList("music"), new DocumentGrants.Uses("{}").of(FOLDER));
        assertEquals(Collections.singletonList("music"), new DocumentGrants.Uses("not a record").of(FOLDER));
    }

    @Test
    public void aSourceNewlyPickedForNotesIsNotMusics() {
        DocumentGrants.Uses uses = new DocumentGrants.Uses("{}");
        uses.add(FOLDER, DocumentGrants.NOTES, false);
        assertEquals(Collections.singletonList("notes"), new DocumentGrants.Uses(uses.toString()).of(FOLDER));
    }

    @Test
    public void musicFromBeforeTheRecordStaysWhenPickedForNotesToo() {
        DocumentGrants.Uses uses = new DocumentGrants.Uses("{}");
        uses.add(FOLDER, DocumentGrants.NOTES, true);
        assertEquals(Arrays.asList("music", "notes"), uses.of(FOLDER));
        assertEquals(Collections.singletonList("notes"), uses.remove(FOLDER, DocumentGrants.MUSIC));
        assertEquals(Collections.singletonList("notes"), new DocumentGrants.Uses(uses.toString()).of(FOLDER));
        assertEquals(Collections.emptyList(), uses.remove(FOLDER, DocumentGrants.NOTES));
    }

    @Test
    public void pickedTwiceForOneUseIsOneUse() {
        DocumentGrants.Uses uses = new DocumentGrants.Uses("{}");
        uses.add(FOLDER, DocumentGrants.NOTES, false);
        uses.add(FOLDER, DocumentGrants.NOTES, true);
        assertEquals(Collections.emptyList(), uses.remove(FOLDER, DocumentGrants.NOTES));
    }
}
