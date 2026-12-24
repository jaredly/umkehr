import {describe, expect, it} from 'vitest';
import {
    catalogDifficultyForGeneratedEntry,
    catalogImageIdFromTitle,
    cleanWikimediaMetadataText,
    commonsFileTitleFromUrl,
    generatedWikimediaCatalogSource,
    parseGeneratedWikimediaCatalogSource,
    parseWikimediaStockImageSources,
    requestWidthForTargetMaxEdge,
} from './wikimediaCatalogGenerator.js';

describe('wikimedia catalog generator helpers', () => {
    it('parses Commons file sources from the stock image list format', () => {
        expect(
            parseWikimediaStockImageSources(`
https://commons.wikimedia.org/wiki/File:%22Alter_Stern%22_in_Siegershausen.jpg | File:"Alter Stern" in Siegershausen.jpg - Wikimedia Commons
ignored
https://commons.wikimedia.org/wiki/File:%27Dactylorhiza_maculata.JPG | File:'Dactylorhiza maculata.JPG - Wikimedia Commons
            `),
        ).toEqual([
            {
                sourceUrl: 'https://commons.wikimedia.org/wiki/File:%22Alter_Stern%22_in_Siegershausen.jpg',
                fileTitle: 'File:"Alter Stern" in Siegershausen.jpg',
            },
            {
                sourceUrl: 'https://commons.wikimedia.org/wiki/File:%27Dactylorhiza_maculata.JPG',
                fileTitle: "File:'Dactylorhiza maculata.JPG",
            },
        ]);
    });

    it('decodes Commons file titles from URLs', () => {
        expect(
            commonsFileTitleFromUrl(
                'https://commons.wikimedia.org/wiki/File:001_Humpback_whale_breaching_in_Ballena_Marine_National_Park_Photo_by_Giles_Laurent.jpg',
            ),
        ).toBe('File:001 Humpback whale breaching in Ballena Marine National Park Photo by Giles Laurent.jpg');
    });

    it('builds stable catalog ids from file titles', () => {
        expect(catalogImageIdFromTitle('File:"Alter Stern" in Siegershausen.jpg')).toBe(
            'alter-stern-in-siegershausen',
        );
        expect(catalogImageIdFromTitle('File:001 Humpback whale Photo by Giles Laurent.jpg')).toBe(
            '001-humpback-whale-photo-by-giles-laurent',
        );
    });

    it('strips Wikimedia HTML metadata', () => {
        expect(
            cleanWikimediaMetadataText(
                '<a href="//commons.wikimedia.org/wiki/User:Giles_Laurent">Giles Laurent</a> &amp; friends',
            ),
        ).toBe('Giles Laurent & friends');
        expect(
            cleanWikimediaMetadataText(
                '<style>.mw-parser-output .messagebox{color:red}</style><span>Visible credit</span>',
            ),
        ).toBe('Visible credit');
    });

    it('converts a longest-edge target into an iiurlwidth request', () => {
        expect(requestWidthForTargetMaxEdge({width: 4000, height: 3000}, 3000)).toBe(3000);
        expect(requestWidthForTargetMaxEdge({width: 1793, height: 2689}, 1440)).toBe(960);
        expect(requestWidthForTargetMaxEdge({width: 640, height: 360}, 3000)).toBe(640);
    });

    it('parses generated catalog source and preserves previous difficulty', () => {
        const previous = parseGeneratedWikimediaCatalogSource(
            generatedWikimediaCatalogSource([
                {id: 'alpha', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Alpha.jpg', difficulty: 'hard'},
                {id: 'beta', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beta.jpg', difficulty: 'medium'},
                {id: 'gamma', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Gamma.jpg', difficulty: 'expert'},
            ]),
        );

        expect(catalogDifficultyForGeneratedEntry({id: 'alpha', sourceUrl: 'new-source'}, previous)).toBe('hard');
        expect(
            catalogDifficultyForGeneratedEntry(
                {id: 'renamed-beta', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Beta.jpg'},
                previous,
            ),
        ).toBe('medium');
        expect(catalogDifficultyForGeneratedEntry({id: 'gamma', sourceUrl: 'other-source'}, previous)).toBe(
            'uncategorized',
        );
        expect(catalogDifficultyForGeneratedEntry({id: 'new', sourceUrl: 'new-source'}, previous)).toBe(
            'uncategorized',
        );
    });
});
