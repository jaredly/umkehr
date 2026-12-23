import type {AttachmentStore, ImageAttachment} from './editorInternals';
import type {
    DocumentAnnotation,
    DocumentBlock,
    DocumentMark,
    ImportDocument,
} from './documentFormat';

export type DocumentFixture = {
    id: string;
    label: string;
    document(): ImportDocument;
    attachments?(): Promise<AttachmentStore>;
};

type FixtureImage = {
    id: string;
    label: string;
    background: string;
    foreground: string;
};

const VALID_IMAGE_ID = 'fixture-generated-image';
const EVERYTHING_SLIDES_IMAGE_ID = 'fixture-everything-slides-image';
export const MISSING_FIXTURE_IMAGE_ID = 'fixture-missing-image';

export const documentFixtures: DocumentFixture[] = [
    {
        id: 'simple-mixed-blocks',
        label: 'Simple mixed blocks',
        document: simpleMixedBlocks,
        attachments: () =>
            generatedImageAttachments([
                {
                    id: VALID_IMAGE_ID,
                    label: 'Fixture image',
                    background: '#dfe9f3',
                    foreground: '#31516b',
                },
            ]),
    },
    {id: 'long-blocks', label: 'Long blocks', document: longBlocks},
    {id: 'marked-long-block', label: 'Marked long block', document: markedLongBlock},
    {id: 'math-equations', label: 'Math equations', document: mathEquations},
    {id: 'large-table', label: 'Large table', document: largeTable},
    {id: 'sparse-table', label: 'Sparse table', document: sparseTable},
    {id: 'complex-table', label: 'Complex table', document: complexTable},
    {id: 'card-columns', label: 'Card columns', document: cardColumns},
    {id: 'positioned-root-blocks', label: 'Positioned root blocks', document: positionedRootBlocks},
    {id: 'slide-deck', label: 'Slide deck', document: slideDeck},
    {id: 'block-crdt-slide-deck', label: 'Block CRDT intro deck', document: blockCrdtSlideDeck},
    {
        id: 'simple-everything-slide-deck',
        label: 'Simple everything slide deck',
        document: simpleEverythingSlideDeck,
        attachments: () =>
            generatedImageAttachments([
                {
                    id: EVERYTHING_SLIDES_IMAGE_ID,
                    label: 'Everything deck',
                    background: '#e8f1ff',
                    foreground: '#1f5c99',
                },
            ]),
    },
    {id: 'deep-list-nesting', label: 'Deep list nesting', document: deepListNesting},
    {id: 'many-nested-rows', label: 'Many nested rows', document: manyNestedRows},
    {id: 'many-blocks', label: 'Many blocks', document: manyBlocks},
    {id: 'mixed-table-and-text', label: 'Mixed table and text', document: mixedTableAndText},
    {id: 'mermaid-diagram', label: 'Mermaid diagram', document: mermaidDiagram},
    {id: 'vega-lite-chart', label: 'Vega-Lite chart', document: vegaLiteChart},
    {id: 'rating-polls', label: 'Rating polls', document: ratingPolls},
    {id: 'answer-polls', label: 'Answer polls', document: answerPolls},
    {id: 'matrix-polls', label: 'Matrix polls', document: matrixPolls},
    {id: 'long-answer-polls', label: 'Long-answer polls', document: longAnswerPolls},
    {
        id: 'code-callouts-images',
        label: 'Code, callouts, and images',
        document: codeCalloutsImages,
        attachments: () =>
            generatedImageAttachments([
                {
                    id: VALID_IMAGE_ID,
                    label: 'Generated diagram',
                    background: '#e9f4eb',
                    foreground: '#236842',
                },
            ]),
    },
    {
        id: 'empty-short-grapheme-blocks',
        label: 'Empty, short, and grapheme blocks',
        document: emptyShortGraphemeBlocks,
    },
];

export const fixtureById = (id: string): DocumentFixture | null =>
    documentFixtures.find((fixture) => fixture.id === id) ?? null;

function simpleMixedBlocks(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 1}, content: 'Fixture document'},
        {
            content: 'This paragraph has bold text, italic text, a link, and a popover note.',
            marks: [
                {type: 'bold', start: 19, end: 28},
                {type: 'italic', start: 30, end: 41},
                {type: 'link', start: 45, end: 49, href: 'https://example.test/fixture'},
            ],
            annotations: [
                {
                    type: 'annotation',
                    presentation: 'popover',
                    start: 57,
                    end: 64,
                    body: [{content: 'Popover body generated from fixture JSON.'}],
                },
            ],
        },
        {type: 'todo', meta: {checked: true}, content: 'Verify fixture replacement'},
        {
            type: 'callout',
            meta: {kind: 'warning'},
            content: 'Generated fixtures are intentionally varied.',
        },
        {type: 'code', meta: {language: 'TypeScript'}, content: 'const fixture = true;'},
        {type: 'blockquote', content: 'A quote block keeps styled block rendering covered.'},
        {
            type: 'list_item',
            meta: {kind: 'ordered'},
            content: 'First ordered item',
            children: [
                {type: 'list_item', meta: {kind: 'unordered'}, content: 'Nested unordered item'},
            ],
        },
        {
            type: 'preview',
            meta: {
                url: 'https://example.test/fixtures',
                preview: {
                    title: 'Fixture Preview',
                    siteName: 'Example',
                    fetchedAt: '2026-06-24T00:00:00Z',
                },
            },
            content: 'Fixture Preview',
        },
        {type: 'image', meta: {attachmentId: VALID_IMAGE_ID, size: 'medium'}},
        {type: 'image', meta: {attachmentId: MISSING_FIXTURE_IMAGE_ID, size: 'small'}},
    ];
}

function positionedRootBlocks(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 1}, content: 'Positioned root blocks'},
        {
            content: 'This paragraph remains in normal document flow below the heading.',
        },
        {
            type: 'callout',
            meta: {kind: 'info'},
            content: 'Root positioned callout with explicit width.',
            style: {
                dims: {left: 420, top: 96, width: 300},
                zIndex: 2,
            },
        },
        {
            type: 'paragraph',
            content: 'Root positioned note with content-sized height.',
            style: {
                dims: {left: 90, top: 210, width: 280},
            },
        },
        {
            type: 'blockquote',
            content: 'A second normal-flow block confirms positioned siblings do not remove every block from the linear document.',
        },
        {
            type: 'todo',
            meta: {checked: false},
            content: 'Root positioned todo with explicit box size.',
            style: {
                dims: {left: 520, top: 280, width: 260, height: 96},
                zIndex: 5,
            },
        },
        {
            type: 'paragraph',
            content: 'Nested layout style renders linearly because its parent is not root.',
            children: [
                {
                    type: 'paragraph',
                    content: 'Ineligible nested child with persisted layout style.',
                    style: {
                        dims: {left: 32, top: 32, width: 220},
                        zIndex: 9,
                    },
                },
            ],
        },
    ];
}

function longBlocks(): ImportDocument {
    return Array.from({length: 4}, (_, index) => ({
        type: 'paragraph',
        content: words(400, `long-${index}`),
    }));
}

function markedLongBlock(): ImportDocument {
    const content = words(600, 'marked');
    return [
        {
            content,
            marks: generatedMarks(content),
            annotations: generatedAnnotations(content),
        },
    ];
}

function mathEquations(): ImportDocument {
    const inlineBasics =
        'Inline math can live inside prose: E = mc^2, a^2 + b^2 = c^2, and \\int_0^1 x^2 dx = 1/3.';
    const namedVariables =
        'Named variables and Greek letters: \\alpha + \\beta = \\gamma, f(x) = \\sin(x), and \\lim_{n \\to \\infty} 1/n = 0.';
    const mixedFormatting =
        'Formatting can sit beside math: bold claim, then y = mx + b, then more text.';
    const tableCell = 'Cell formula: A = \\pi r^2';

    return [
        {type: 'heading', meta: {level: 1}, content: 'Math equation fixture'},
        {
            content: inlineBasics,
            marks: [
                mathMark(inlineBasics, 'E = mc^2'),
                mathMark(inlineBasics, 'a^2 + b^2 = c^2'),
                mathMark(inlineBasics, '\\int_0^1 x^2 dx = 1/3'),
            ],
        },
        {
            content: namedVariables,
            marks: [
                mathMark(namedVariables, '\\alpha + \\beta = \\gamma'),
                mathMark(namedVariables, 'f(x) = \\sin(x)'),
                mathMark(namedVariables, '\\lim_{n \\to \\infty} 1/n = 0'),
            ],
        },
        displayMathBlock(String.raw`x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}`),
        displayMathBlock(String.raw`\sum_{k=0}^{n} k = \frac{n(n + 1)}{2}`),
        displayMathBlock(
            String.raw`\begin{bmatrix} a & b \\ c & d \end{bmatrix}\begin{bmatrix} x \\ y \end{bmatrix} = \begin{bmatrix} ax + by \\ cx + dy \end{bmatrix}`,
        ),
        displayMathBlock(
            String.raw`\begin{aligned} f(x) &= x^2 + 2x + 1 \\ &= (x + 1)^2 \end{aligned}`,
        ),
        {
            type: 'blockquote',
            content: mixedFormatting,
            marks: [{type: 'bold', start: 33, end: 43}, mathMark(mixedFormatting, 'y = mx + b')],
        },
        {
            type: 'table',
            content: 'Math in table cells',
            children: [
                {
                    content: 'Geometry',
                    children: [
                        {content: tableCell, marks: [mathMark(tableCell, 'A = \\pi r^2')]},
                        displayMathBlock(String.raw`V = \frac{4}{3}\pi r^3`),
                    ],
                },
                {
                    content: 'Calculus',
                    children: [
                        displayMathBlock(String.raw`\frac{d}{dx}x^n = nx^{n - 1}`),
                        displayMathBlock(String.raw`\int e^x\,dx = e^x + C`),
                    ],
                },
            ],
        },
    ];
}

const mathMark = (content: string, source: string, display = false): DocumentMark => {
    const start = content.indexOf(source);
    if (start < 0) throw new Error(`missing math source ${source}`);
    return {type: 'math', start, end: start + source.length, ...(display ? {display: true} : {})};
};

const displayMathBlock = (source: string): DocumentBlock => ({
    content: source,
    marks: [mathMark(source, source, true)],
});

function slideDeck(): ImportDocument {
    return [
        {
            type: 'slide_deck',
            meta: {width: 1600, height: 900, footer: 'deck-title-and-slide-number'},
            content: 'Quarterly review',
            children: [
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#ffffff'},
                    content: 'Highlights',
                    children: [
                        {type: 'heading', meta: {level: 2}, content: 'Revenue grew 18%'},
                        {
                            type: 'paragraph',
                            content: 'Expansion was strongest in self-serve accounts.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: false, transition: 'slide'}, style: {'background-color': '#f3f8ff'},
                    content: 'Hidden title slide',
                    children: [
                        {type: 'blockquote', content: 'The title stays editable in outline mode.'},
                        {
                            type: 'table',
                            content: 'Regional summary',
                            children: [
                                {
                                    content: 'North America',
                                    children: [{content: '+22%'}, {content: 'Stable churn'}],
                                },
                                {
                                    content: 'Europe',
                                    children: [{content: '+13%'}, {content: 'Pipeline building'}],
                                },
                            ],
                        },
                    ],
                },
                {type: 'paragraph', content: 'Outline-only deck note'},
            ],
        },
        {
            type: 'slide',
            meta: {showTitle: true, transition: 'none'}, style: {'background-color': '#fff7ed'},
            content: 'Orphan slide',
            children: [
                {type: 'todo', meta: {checked: false}, content: 'Promote into a deck later'},
            ],
        },
    ];
}

function blockCrdtSlideDeck(): ImportDocument {
    return [
        {
            type: 'slide_deck',
            meta: {width: 1920, height: 1080, footer: 'deck-title-and-slide-number'},
            content: 'Block CRDT and block rich text',
            children: [
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#f8fbff'},
                    content: 'Local-first structured editing',
                    children: [
                        {
                            type: 'heading',
                            meta: {level: 2},
                            content: 'Block CRDT + block-rich-text',
                        },
                        {
                            content:
                                'A demo editor built around stable block ids, rich inline text, and collaborative operations.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#ffffff'},
                    content: 'Why a block CRDT?',
                    children: [
                        {content: 'Documents are more than one text buffer.'},
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content: 'Blocks move, nest, split, join, and carry metadata.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content:
                                'Characters and blocks keep stable identities across replicas.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#f4fbf7'},
                    content: "Refresher on Peritext's CRDT",
                    children: [
                        {
                            type: 'code',
                            meta: {language: 'mermaid', preview: 'mermaid'},
                            content: `
graph LR
subgraph Block B
direction RL
A2(h 2:A)   --> A1(t 1:A)
A3(e 3:A)   --> A2
A4(_ 4:A)   --> A3
B5(r 5:B)   -- concurrent --> A4
B6(e 6:B)   --> B5
B7(d 7:B)   --> B6
B8(_ 8:B)   --> B7
A5(d 5:A)   -- inserts --> A4
A6(o 6:A)   --> A5
A7(g 7:A)   --> A6
end`,
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#ffffff'},
                    content: 'Why a block CRDT?',
                    children: [
                        {content: 'Documents are more than one text buffer.'},
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content: 'Blocks move, nest, split, join, and carry metadata.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content:
                                'Characters and blocks keep stable identities across replicas.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#fffaf0'},
                    content: 'Operations',
                    children: [
                        {
                            content:
                                'The editor records intent as operations that peers can replay in any order.',
                        },
                        {
                            type: 'code',
                            meta: {language: 'text'},
                            content: 'insert text\nmove block\nset metadata\nmark range',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#ffffff'},
                    content: 'Rich block metadata',
                    children: [
                        {
                            content:
                                'Block metadata turns the same tree primitive into app-level structures.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content:
                                'Headings, todos, tables, card columns, polls, previews, images, and slides',
                        },
                        {
                            type: 'callout',
                            meta: {kind: 'info'},
                            content:
                                'The CRDT core stays generic; the example owns presentation semantics.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f7f7ff'},
                    content: 'Retained selections',
                    children: [
                        {
                            content:
                                'Selections can stay meaningful while inactive replicas receive remote edits.',
                        },
                        {
                            type: 'blockquote',
                            content:
                                'A caret follows logical content, not just a stale numeric offset.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#ffffff'},
                    content: 'Block-rich-text UI',
                    children: [
                        {content: 'The example layers editor behavior over the CRDT model.'},
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content: 'Toolbar commands update block metadata and marks.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content: 'Drag handles reorder blocks and structured children.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'unordered'},
                            content:
                                'Fixtures exercise import, export, rendering, and editing paths.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f3f8ff'},
                    content: 'Slides as blocks',
                    children: [
                        {
                            content:
                                'A deck is a block. Each slide is a child block. Slide contents are normal nested blocks.',
                        },
                        {type: 'todo', meta: {checked: true}, content: 'Editable in outline mode'},
                        {
                            type: 'todo',
                            meta: {checked: true},
                            content: 'Rendered in overview and presentation modes',
                        },
                        {
                            type: 'todo',
                            meta: {checked: false},
                            content: 'Ready for richer templates and layouts',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#ffffff'},
                    content: 'What this unlocks',
                    children: [
                        {
                            content:
                                'Structured collaborative documents can mix prose, data, tasks, and presentation surfaces.',
                        },
                        {
                            type: 'callout',
                            meta: {kind: 'warning'},
                            content:
                                'The hard part is preserving intent across concurrent structural edits.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f9fbf7'},
                    content: 'Next directions',
                    children: [
                        {
                            type: 'heading',
                            meta: {level: 2},
                            content: 'Make the model easier to build on',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'ordered'},
                            content: 'Polish slide templates and layouts.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'ordered'},
                            content:
                                'Broaden stress tests for move, split, join, and retained selection behavior.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'ordered'},
                            content: 'Keep the demo compact enough to inspect and modify.',
                        },
                    ],
                },
            ],
        },
    ];
}

function simpleEverythingSlideDeck(): ImportDocument {
    return [
        {
            type: 'slide_deck',
            meta: {width: 1600, height: 900, footer: 'deck-title-and-slide-number'},
            content: 'Everything blocks',
            children: [
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#f8fbff'},
                    content: 'Inline and text blocks',
                    children: [
                        {type: 'heading', meta: {level: 2}, content: 'Rich inline coverage'},
                        inlineShowcaseBlock(),
                        {
                            type: 'blockquote',
                            content: 'A quote block keeps quoted prose visible inside the deck.',
                        },
                        {
                            type: 'list_item',
                            meta: {kind: 'ordered'},
                            content: 'Ordered parent item',
                            children: [
                                {
                                    type: 'list_item',
                                    meta: {kind: 'unordered'},
                                    content: 'Nested unordered child item',
                                },
                            ],
                        },
                        {
                            type: 'todo',
                            meta: {checked: true},
                            content: 'Todo block rendered inside a slide',
                        },
                        {
                            type: 'recipe_ingredient',
                            content: '2 cups structured blocks, folded gently',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#ffffff'},
                    content: 'Diagrams and data',
                    children: [
                        {
                            type: 'code',
                            meta: {language: 'mermaid', preview: 'mermaid'},
                            content: [
                                'graph TD',
                                '  Source[Fixture JSON] --> Import[Import document]',
                                '  Import --> Render[Slide renderer]',
                                '  Import --> Export[Export document]',
                            ].join('\n'),
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'},
                    style: {'background-color': '#f6fbf8'},
                    content: 'Positioned slide layout',
                    children: [
                        {
                            type: 'paragraph',
                            content: 'This normal-flow paragraph stays in the slide body.',
                        },
                        {
                            type: 'callout',
                            meta: {kind: 'info'},
                            content: 'Positioned callout in logical slide coordinates.',
                            style: {
                                dims: {left: 940, top: 170, width: 430},
                                zIndex: 3,
                            },
                        },
                        {
                            type: 'paragraph',
                            content: 'Positioned note with explicit size.',
                            style: {
                                dims: {left: 210, top: 420, width: 420, height: 150},
                                zIndex: 1,
                            },
                        },
                        {
                            type: 'blockquote',
                            content: 'Another normal-flow block confirms mixed slide layout.',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#ffffff'},
                    content: 'Diagrams and data 2',
                    children: [
                        {
                            type: 'code',
                            meta: {language: 'vega-lite', preview: 'vega-lite'},
                            content: [
                                '$schema: https://vega.github.io/schema/vega-lite/v5.json',
                                'width: 300',
                                'height: 150',
                                'data:',
                                '  values:',
                                '    - block: Text',
                                '      count: 6',
                                '    - block: Media',
                                '      count: 3',
                                '    - block: Structure',
                                '      count: 5',
                                'mark: bar',
                                'encoding:',
                                '  x:',
                                '    field: block',
                                '    type: nominal',
                                '  y:',
                                '    field: count',
                                '    type: quantitative',
                            ].join('\n'),
                        },
                        {
                            type: 'code',
                            meta: {language: 'TypeScript'},
                            content: 'const everyBlockType = true;',
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#fffaf0'},
                    content: 'Callouts, notes, and popovers',
                    children: [
                        {
                            type: 'callout',
                            meta: {kind: 'info'},
                            content: 'Info callout: neutral supporting context.',
                        },
                        {
                            type: 'callout',
                            meta: {kind: 'warning'},
                            content: 'Warning callout: check presentation overflow.',
                        },
                        {
                            type: 'callout',
                            meta: {kind: 'error'},
                            content: 'Error callout: visible critical state.',
                        },
                        annotationShowcaseBlock(),
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f4fbf7'},
                    content: 'Structured blocks',
                    children: [
                        {
                            type: 'table',
                            content: 'Release matrix',
                            children: [
                                {
                                    content: 'Header',
                                    children: [
                                        {content: 'Area'},
                                        {content: 'Status'},
                                        {content: 'Owner'},
                                    ],
                                },
                                {
                                    content: 'Row 1',
                                    children: [
                                        {content: 'Editor'},
                                        {content: 'Ready'},
                                        {content: 'Core'},
                                    ],
                                },
                                {
                                    content: 'Row 2',
                                    children: [
                                        {content: 'Slides'},
                                        {content: 'Review'},
                                        {content: 'UX'},
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f4fbf7'},
                    content: 'Structured blocks 2',
                    children: [
                        {
                            type: 'columns',
                            meta: {display: 'cards'},
                            content: 'Card columns',
                            children: [
                                {
                                    content: 'todo',
                                    children: [
                                        {content: 'Check nested deck'},
                                        {content: 'Review annotations'},
                                    ],
                                },
                                {
                                    content: 'doing',
                                    children: [{content: 'Render media previews'}],
                                },
                                {
                                    content: 'done',
                                    children: [
                                        {
                                            type: 'todo',
                                            meta: {checked: true},
                                            content: 'Import fixture',
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'fade'}, style: {'background-color': '#ffffff'},
                    content: 'Polls and embeds',
                    children: [
                        {
                            type: 'poll',
                            meta: {
                                kind: 'rating',
                                allowChange: true,
                                max: 5,
                                ratingPresentation: 'stars',
                                votes: {
                                    fixture: {type: 'single', optionId: '5', ts: '00040'},
                                },
                            },
                            content: 'How complete is this slide fixture?',
                        },
                        {
                            type: 'poll',
                            meta: {
                                kind: 'children',
                                choiceMode: 'multiple',
                                allowChange: true,
                                votes: {},
                            },
                            content: 'Which block groups should stay in smoke tests?',
                            children: [
                                {content: 'Inline marks'},
                                {content: 'Structured children'},
                                {content: 'Media previews'},
                            ],
                        },
                        {
                            type: 'poll',
                            meta: {
                                kind: 'matrix',
                                choiceMode: 'single',
                                allowChange: true,
                                votes: {},
                            },
                            content: 'Where should coverage improve?',
                            children: [
                                {
                                    content: 'Rows',
                                    children: [
                                        {content: 'Import'},
                                        {content: 'Render'},
                                        {content: 'Export'},
                                    ],
                                },
                                {
                                    content: 'Columns',
                                    children: [
                                        {content: 'Low'},
                                        {content: 'Medium'},
                                        {content: 'High'},
                                    ],
                                },
                            ],
                        },
                    ],
                },
                {
                    type: 'slide',
                    meta: {showTitle: true, transition: 'slide'}, style: {'background-color': '#f7f7ff'},
                    content: 'Image, preview, and nested deck',
                    children: [
                        {
                            type: 'image',
                            meta: {attachmentId: EVERYTHING_SLIDES_IMAGE_ID, size: 'large'},
                        },
                        {
                            type: 'preview',
                            meta: {
                                url: 'https://example.test/everything-slide-deck',
                                preview: {
                                    title: 'Everything Slide Deck',
                                    description: 'Fixture preview metadata for a slide deck.',
                                    siteName: 'Example',
                                    fetchedAt: '2026-06-25T00:00:00Z',
                                },
                            },
                            content: 'Everything Slide Deck',
                        },
                        {
                            type: 'slide_deck',
                            meta: {width: 640, height: 360, footer: 'slide-number'},
                            content: 'Nested mini deck',
                            children: [
                                {
                                    type: 'slide',
                                    meta: {
                                        showTitle: true,
                                        transition: 'none',
                                    },
                                    style: {'background-color': '#ffffff'},
                                    content: 'Nested one',
                                    children: [
                                        {type: 'paragraph', content: 'A deck inside a slide.'},
                                    ],
                                },
                                {
                                    type: 'slide',
                                    meta: {
                                        showTitle: true,
                                        transition: 'fade',
                                    },
                                    style: {'background-color': '#eef7f0'},
                                    content: 'Nested two',
                                    children: [
                                        {
                                            type: 'callout',
                                            meta: {kind: 'info'},
                                            content:
                                                'Small enough to inspect without dominating the parent slide.',
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    ];
}

function largeTable(): ImportDocument {
    return [
        {
            type: 'table',
            content: 'Large table fixture',
            children: Array.from({length: 5}, (_, row) => ({
                content: `Row ${row + 1}`,
                children: Array.from({length: 7}, (_, column) => ({
                    content: `Cell ${row + 1}-${column + 1} value`,
                })),
            })),
        },
    ];
}

function ratingPolls(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Poll fixture'},
        {
            type: 'poll',
            meta: {kind: 'rating', allowChange: true, max: 5, votes: {}},
            content: 'How useful is this example?',
        },
        {
            type: 'poll',
            meta: {
                kind: 'rating',
                allowChange: true,
                max: 5,
                votes: {
                    ulrich: {type: 'single', optionId: '5', ts: '00010'},
                    uwe: {type: 'single', optionId: '4', ts: '00011'},
                },
            },
            content: 'How polished is the current poll UI?',
        },
        {
            type: 'poll',
            meta: {
                kind: 'rating',
                allowChange: false,
                max: 5,
                votes: {
                    ulrich: {type: 'single', optionId: '3', ts: '00012'},
                },
            },
            content: 'Locked poll: how risky is the metadata merge?',
        },
    ];
}

function answerPolls(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Answer poll fixture'},
        {
            type: 'poll',
            meta: {
                kind: 'children',
                choiceMode: 'single',
                allowChange: true,
                votes: {
                    ulrich: {type: 'single', optionId: 'archived-answer', ts: '00010'},
                },
            },
            content: 'Which direction should we explore next?',
            children: [
                {content: 'Matrix polls'},
                {content: 'Long-answer polls'},
                {content: 'Export polish'},
            ],
        },
        {
            type: 'poll',
            meta: {
                kind: 'children',
                choiceMode: 'multiple',
                allowChange: true,
                votes: {},
            },
            content: 'Which improvements matter?',
            children: [
                {content: 'Accessibility'},
                {content: 'Offline conflict tests'},
                {content: 'Mobile layout'},
            ],
        },
    ];
}

function matrixPolls(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Matrix poll fixture'},
        {
            type: 'poll',
            meta: {
                kind: 'matrix',
                choiceMode: 'single',
                allowChange: true,
                votes: {
                    ulrich: {
                        type: 'matrix',
                        answers: {
                            'row-archived': 'column-archived',
                        },
                        ts: '00020',
                    },
                },
            },
            content: 'How do these areas feel?',
            children: [
                {
                    content: 'Rows',
                    children: [{content: 'Editing'}, {content: 'Sync'}, {content: 'Export'}],
                },
                {
                    content: 'Columns',
                    children: [{content: 'Needs work'}, {content: 'Good'}, {content: 'Excellent'}],
                },
                {content: 'Ignored extra child'},
            ],
        },
        {
            type: 'poll',
            meta: {
                kind: 'matrix',
                choiceMode: 'multiple',
                allowChange: true,
                votes: {},
            },
            content: 'Which teams should review each area?',
            children: [
                {
                    content: 'Rows',
                    children: [{content: 'Accessibility'}, {content: 'Persistence'}],
                },
                {
                    content: 'Columns',
                    children: [{content: 'Design'}, {content: 'Engineering'}, {content: 'QA'}],
                },
            ],
        },
    ];
}

function longAnswerPolls(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Long-answer poll fixture'},
        {
            type: 'poll',
            meta: {
                kind: 'long',
                allowChange: true,
                votes: {
                    ulrich: {
                        type: 'long',
                        text: 'The merge semantics are the most interesting part.',
                        ts: '00030',
                    },
                    uwe: {
                        type: 'long',
                        text: 'The UI should stay compact inside the editor.',
                        ts: '00031',
                    },
                },
            },
            content: 'What should we improve next?',
        },
        {
            type: 'poll',
            meta: {
                kind: 'long',
                allowChange: false,
                votes: {},
            },
            content: 'Locked long-answer prompt',
        },
    ];
}

function sparseTable(): ImportDocument {
    return [
        {
            type: 'table',
            content: 'Sparse table fixture',
            children: [7, 4, 6, 2, 5].map((cellCount, row) => ({
                content: `Sparse row ${row + 1}`,
                children: Array.from({length: cellCount}, (_, column) => ({
                    content: `Sparse ${row + 1}-${column + 1}`,
                })),
            })),
        },
    ];
}

function complexTable(): ImportDocument {
    return [
        {
            type: 'table',
            content: 'Complex table fixture',
            children: [
                {
                    content: 'Header row',
                    children: [{content: 'Area'}, {content: 'Nested content'}, {content: 'Status'}],
                },
                {
                    content: 'Row with nested table in cell',
                    children: [
                        {content: 'Planning'},
                        {
                            content: 'Nested table lives below',
                            children: [smallNestedTable('Cell nested table')],
                        },
                        {content: 'Active'},
                    ],
                },
                smallNestedTable('Row nested table'),
                {
                    content: 'Row with list in cell',
                    children: [
                        {content: 'Execution'},
                        {
                            content: 'Checklist',
                            children: [
                                {type: 'list_item', content: 'First nested task'},
                                {type: 'list_item', content: 'Second nested task'},
                            ],
                        },
                        {content: 'Queued'},
                    ],
                },
            ],
        },
    ];
}

function cardColumns(): ImportDocument {
    return [
        {
            type: 'columns',
            meta: {display: 'cards'},
            content: 'Launch board',
            children: [
                {
                    content: 'todo',
                    children: [
                        {
                            content: 'Draft release notes',
                            children: [
                                {
                                    type: 'todo',
                                    meta: {checked: false},
                                    content: 'Collect screenshots',
                                },
                                {content: 'Confirm publish date'},
                            ],
                        },
                        {
                            type: 'code',
                            meta: {language: 'text'},
                            content: 'owner: docs\nrisk: medium',
                        },
                    ],
                },
                {
                    content: 'in progress',
                    children: [
                        {type: 'todo', meta: {checked: false}, content: 'QA import/export'},
                        {
                            type: 'callout',
                            meta: {kind: 'warning'},
                            content: 'Design review pending',
                        },
                    ],
                },
                {
                    content: 'done',
                    children: [
                        {type: 'todo', meta: {checked: true}, content: 'Kickoff'},
                        smallNestedTable('Metrics card'),
                    ],
                },
            ],
        },
    ];
}

function deepListNesting(): ImportDocument {
    return [nestedList(5, 1)];
}

function manyNestedRows(): ImportDocument {
    return Array.from({length: 60}, (_, index) => nestedList(5, index + 1));
}

function manyBlocks(): ImportDocument {
    return Array.from(
        {length: 200},
        (_, index) =>
            ({
                type: blockTypeForIndex(index),
                ...(blockTypeForIndex(index) === 'todo' ? {meta: {checked: index % 4 === 0}} : {}),
                ...(blockTypeForIndex(index) === 'callout'
                    ? {meta: {kind: calloutKindForIndex(index)}}
                    : {}),
                content: words(10, `many-${index}`),
            }) as DocumentBlock,
    );
}

function mixedTableAndText(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Table boundaries'},
        {content: 'Paragraph before the table to test navigation into the grid.'},
        ...largeTable(),
        {content: 'Paragraph after the table to test navigation out of the grid.'},
    ];
}

function mermaidDiagram(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Mermaid diagram fixture'},
        {
            type: 'code',
            meta: {language: 'mermaid', preview: 'mermaid'},
            content: [
                'graph TD',
                '  A[Draft source] --> B{Render?}',
                '  B -->|View| C[Diagram preview]',
                '  B -->|Edit| D[Code-like editor]',
                '  D --> A',
            ].join('\n'),
        },
        {
            content:
                'Use the Mermaid block toggle to switch between editing source and viewing the rendered diagram.',
        },
    ];
}

function vegaLiteChart(): ImportDocument {
    return [
        {type: 'heading', meta: {level: 2}, content: 'Vega-Lite chart fixture'},
        {
            type: 'code',
            meta: {language: 'vega-lite', preview: 'vega-lite'},
            content: [
                '$schema: https://vega.github.io/schema/vega-lite/v5.json',
                'width: 320',
                'height: 180',
                'data:',
                '  values:',
                '    - category: Alpha',
                '      value: 28',
                '    - category: Beta',
                '      value: 55',
                '    - category: Gamma',
                '      value: 43',
                'mark: bar',
                'encoding:',
                '  x:',
                '    field: category',
                '    type: nominal',
                '  y:',
                '    field: value',
                '    type: quantitative',
            ].join('\n'),
        },
        {content: 'Use split view to edit the chart spec while watching the preview.'},
    ];
}

function codeCalloutsImages(): ImportDocument {
    return [
        {
            type: 'code',
            meta: {language: 'JavaScript'},
            content: 'function fixture() {\n  return true;\n}',
        },
        {type: 'callout', meta: {kind: 'info'}, content: 'Info callout'},
        {type: 'callout', meta: {kind: 'warning'}, content: 'Warning callout'},
        {type: 'callout', meta: {kind: 'error'}, content: 'Error callout'},
        {type: 'image', meta: {attachmentId: VALID_IMAGE_ID, size: 'large'}},
        {type: 'image', meta: {attachmentId: MISSING_FIXTURE_IMAGE_ID, size: 'medium'}},
    ];
}

function emptyShortGraphemeBlocks(): ImportDocument {
    return [
        {content: ''},
        {type: 'todo', content: '', meta: {checked: false}},
        {content: 'x'},
        {
            content: 'a👨‍👩‍👧‍👦b café',
            marks: [
                {type: 'bold', start: 1, end: 2},
                {type: 'italic', start: 3, end: 8},
            ],
        },
    ];
}

const inlineShowcaseBlock = (): DocumentBlock => {
    const content =
        'Inline marks cover bold, italic, strike, code, link, and math like E = mc^2 in one paragraph.';
    return {
        type: 'paragraph',
        content,
        marks: [
            textMark(content, 'bold', {type: 'bold'}),
            textMark(content, 'italic', {type: 'italic'}),
            textMark(content, 'strike', {type: 'strikethrough'}),
            textMark(content, 'code', {type: 'code', language: 'text'}),
            textMark(content, 'link', {type: 'link', href: 'https://example.test/everything'}),
            textMark(content, 'E = mc^2', {type: 'math'}),
        ],
    };
};

const annotationShowcaseBlock = (): DocumentBlock => {
    const content =
        'Annotations include popover notes, sidebar notes, and footnotes in a single block.';
    return {
        type: 'paragraph',
        content,
        annotations: [
            textAnnotation(content, 'popover notes', 'popover', 'Popover annotation body.'),
            textAnnotation(content, 'sidebar notes', 'sidebar', 'Sidebar annotation body.'),
            textAnnotation(content, 'footnotes', 'footnote', 'Footnote annotation body.'),
        ],
    };
};

const textMark = (
    content: string,
    source: string,
    mark:
        | {type: 'bold' | 'italic' | 'strikethrough'}
        | {type: 'code'; language?: string}
        | {type: 'math'; display?: boolean}
        | {type: 'link'; href: string},
): DocumentMark => {
    const start = content.indexOf(source);
    if (start < 0) throw new Error(`missing mark source ${source}`);
    return {...mark, start, end: start + source.length};
};

const textAnnotation = (
    content: string,
    source: string,
    presentation: DocumentAnnotation['presentation'],
    body: string,
): DocumentAnnotation => {
    const start = content.indexOf(source);
    if (start < 0) throw new Error(`missing annotation source ${source}`);
    return {
        type: 'annotation',
        presentation,
        start,
        end: start + source.length,
        body: [{content: body}],
    };
};

const smallNestedTable = (title: string): DocumentBlock => ({
    type: 'table',
    content: title,
    children: [
        {content: 'Nested row 1', children: [{content: 'N1 A'}, {content: 'N1 B'}]},
        {content: 'Nested row 2', children: [{content: 'N2 A'}, {content: 'N2 B'}]},
    ],
});

const nestedList = (depth: number, index: number): DocumentBlock => ({
    type: 'list_item',
    meta: {kind: depth % 2 === 0 ? 'ordered' : 'unordered'},
    content: `Nested list depth ${index}`,
    ...(depth > 1 ? {children: [nestedList(depth - 1, index + 1)]} : {}),
});

const vocabulary = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'q'];

const words = (count: number, seed: string): string =>
    Array.from(
        {length: count},
        (_, index) => vocabulary[(index + seed.length) % vocabulary.length],
    ).join(' ');

const wordRanges = (content: string): Array<{start: number; end: number}> => {
    const ranges: Array<{start: number; end: number}> = [];
    let offset = 0;
    for (const word of content.split(' ')) {
        ranges.push({start: offset, end: offset + word.length});
        offset += word.length + 1;
    }
    return ranges;
};

const generatedMarks = (content: string): DocumentMark[] => {
    const ranges = wordRanges(content);
    const marks: DocumentMark[] = [];
    const cycle = ['bold', 'italic', 'strikethrough', 'code', 'link'] as const;
    for (let wordIndex = 0; wordIndex < ranges.length; wordIndex += 10) {
        const type = cycle[(wordIndex / 10) % cycle.length];
        const length = 1 + ((wordIndex / 10) % 3);
        const start = ranges[wordIndex].start;
        const end = ranges[Math.min(ranges.length - 1, wordIndex + length - 1)].end;
        if (type === 'link') {
            marks.push({type, start, end, href: `https://example.test/mark/${wordIndex}`});
        } else if (type === 'code') {
            marks.push({type, start, end, language: 'text'});
        } else {
            marks.push({type, start, end});
        }
    }
    return marks;
};

const generatedAnnotations = (content: string): DocumentAnnotation[] => {
    const ranges = wordRanges(content);
    const presentations = ['popover', 'sidebar', 'footnote'] as const;
    const annotations: DocumentAnnotation[] = [];
    for (let wordIndex = 50; wordIndex < ranges.length; wordIndex += 90) {
        const start = ranges[wordIndex].start;
        const end = ranges[Math.min(ranges.length - 1, wordIndex + 1)].end;
        const presentation = presentations[((wordIndex - 50) / 90) % presentations.length];
        annotations.push({
            type: 'annotation',
            presentation,
            start,
            end,
            body: [{content: `${presentation} annotation for words ${wordIndex}-${wordIndex + 1}`}],
        });
    }
    return annotations;
};

const blockTypeForIndex = (index: number): DocumentBlock['type'] => {
    if (index % 20 === 0) return 'callout';
    if (index % 10 === 0) return 'todo';
    if (index % 15 === 0) return 'blockquote';
    return 'paragraph';
};

const calloutKindForIndex = (index: number) => (['info', 'warning', 'error'] as const)[index % 3];

const generatedImageAttachments = async (images: FixtureImage[]): Promise<AttachmentStore> => {
    const attachments: AttachmentStore = new Map();
    for (const image of images) {
        attachments.set(image.id, await generatedImageAttachment(image));
    }
    return attachments;
};

const generatedImageAttachment = async (image: FixtureImage): Promise<ImageAttachment> => {
    const width = 640;
    const height = 360;
    const dataUrl = await canvasDataUrl(width, height, image);
    return {
        id: image.id,
        objectUrl: dataUrl,
        name: `${image.id}.png`,
        mimeType: 'image/png',
        width,
        height,
        uploadStatus: 'local',
        bytes: dataUrl,
    };
};

const canvasDataUrl = async (
    width: number,
    height: number,
    image: FixtureImage,
): Promise<string> => {
    if (typeof document === 'undefined') return fallbackSvgDataUrl(width, height, image);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    let context: CanvasRenderingContext2D | null = null;
    try {
        context = canvas.getContext('2d');
    } catch {
        return fallbackSvgDataUrl(width, height, image);
    }
    if (!context) return fallbackSvgDataUrl(width, height, image);
    context.fillStyle = image.background;
    context.fillRect(0, 0, width, height);
    context.fillStyle = image.foreground;
    context.fillRect(48, 48, width - 96, height - 96);
    context.fillStyle = '#ffffff';
    context.font = 'bold 42px sans-serif';
    context.fillText(image.label, 86, 185);
    try {
        return canvas.toDataURL('image/png');
    } catch {
        return fallbackSvgDataUrl(width, height, image);
    }
};

const fallbackSvgDataUrl = (width: number, height: number, image: FixtureImage): string => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${image.background}"/><rect x="48" y="48" width="${width - 96}" height="${height - 96}" fill="${image.foreground}"/><text x="86" y="185" fill="white" font-family="sans-serif" font-size="42" font-weight="700">${escapeSvgText(image.label)}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
};

const escapeSvgText = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
