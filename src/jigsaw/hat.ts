import type {Coord} from './types.js';

type RandomSource = () => number;
type Affine = [number, number, number, number, number, number];
type Bounds = {left: number; top: number; width: number; height: number};

type HatPatchOptions = {
    imageSize: {width: number; height: number};
    shapesAcross: number;
    origin: Coord;
    random: RandomSource;
};

export type HatPatchTile = {
    polygon: Coord[];
};

const sqrt3 = Math.sqrt(3);
const halfSqrt3 = sqrt3 / 2;
const hatArea = 8 * sqrt3;
const ident: Affine = [1, 0, 0, 0, 1, 0];

const hatOutline = [
    hexPt(0, 0),
    hexPt(-1, -1),
    hexPt(0, -2),
    hexPt(2, -2),
    hexPt(2, -1),
    hexPt(4, -2),
    hexPt(5, -1),
    hexPt(4, 0),
    hexPt(3, 0),
    hexPt(2, 2),
    hexPt(0, 3),
    hexPt(0, 2),
    hexPt(-1, 2),
];

export function buildHatPatch({
    imageSize,
    shapesAcross,
    origin,
    random,
}: HatPatchOptions): Coord[][] {
    const hatBounds = boundsForPolygon(hatOutline);
    let scale = imageSize.width / (clamp(shapesAcross, 1, 80) * hatBounds.width);
    const targetTileArea = hatArea * scale * scale;
    const desiredPieceCount = Math.max(1, Math.round((imageSize.width * imageSize.height) / targetTileArea));
    let tiles = initialMetatiles();
    let best: Coord[][] | null = null;

    for (let attempt = 0; attempt < 8; attempt++) {
        tiles = growUntilUseful(tiles, imageSize, desiredPieceCount, scale);
        const selected = tiles[0];
        const generated = transformedImagePatch(selected, imageSize, scale, targetTileArea, origin, random);
        if (!best || countDistance(generated.length, desiredPieceCount) < countDistance(best.length, desiredPieceCount)) {
            best = generated;
        }
        if (generated.length >= desiredPieceCount * 0.65 && generated.length <= desiredPieceCount * 1.5) {
            return generated;
        }
        if (generated.length <= 0) {
            scale *= 0.75;
        } else {
            scale *= clamp(Math.sqrt(generated.length / desiredPieceCount), 0.65, 1.5);
        }
    }

    return best ?? [];
}

function growUntilUseful(
    tiles: [MetaTile, MetaTile, MetaTile, MetaTile],
    imageSize: {width: number; height: number},
    desiredPieceCount: number,
    scale: number,
) {
    let current = tiles;
    for (let level = 0; level < 8; level++) {
        const selected = current[0];
        const bounds = boundsForPolygon(selected.shape);
        const polygons = selected.polygons(ident);
        if (
            bounds.width * scale >= imageSize.width * 2 &&
            bounds.height * scale >= imageSize.height * 2 &&
            polygons.length >= Math.max(16, desiredPieceCount * 1.8)
        ) {
            return current;
        }
        const patch = constructPatch(...current);
        current = constructMetatiles(patch);
    }
    return current;
}

function transformedImagePatch(
    metatile: MetaTile,
    imageSize: {width: number; height: number},
    scale: number,
    targetTileArea: number,
    origin: Coord,
    random: RandomSource,
) {
    const rotation = Math.floor(random() * 6) * (Math.PI / 3);
    const reflected = random() < 0.5;
    const transformPoint = transformFor(scale, rotation, reflected);
    const outline = metatile.shape.map(transformPoint);
    const outlineBounds = boundsForPolygon(outline);
    const txRange = {
        min: imageSize.width - outlineBounds.left - outlineBounds.width,
        max: -outlineBounds.left,
    };
    const tyRange = {
        min: imageSize.height - outlineBounds.top - outlineBounds.height,
        max: -outlineBounds.top,
    };
    const translation = chooseTranslation(outline, txRange, tyRange, imageSize, origin);
    const polygons = metatile
        .polygons(ident)
        .map((polygon) => polygon.map((point) => add(transformPoint(point), translation)).reverse());
    const minOverlapArea = Math.max(1e-6, targetTileArea * 0.0001);

    return polygons.filter((polygon) => polygonArea(clipPolygonToRect(polygon, imageSize)) > minOverlapArea);
}

function transformFor(scale: number, rotation: number, reflected: boolean) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    return (point: Coord): Coord => {
        const x = reflected ? -point.x : point.x;
        const y = point.y;
        return {
            x: (x * cos - y * sin) * scale,
            y: (x * sin + y * cos) * scale,
        };
    };
}

function chooseTranslation(
    outline: Coord[],
    txRange: {min: number; max: number},
    tyRange: {min: number; max: number},
    imageSize: {width: number; height: number},
    origin: Coord,
) {
    const fallback = {
        x: (txRange.min + txRange.max) / 2,
        y: (tyRange.min + tyRange.max) / 2,
    };
    if (txRange.min > txRange.max || tyRange.min > tyRange.max) return fallback;

    const candidate = {
        x: txRange.min + clamp(origin.x, 0, 1) * (txRange.max - txRange.min),
        y: tyRange.min + clamp(origin.y, 0, 1) * (tyRange.max - tyRange.min),
    };
    if (imageRectCorners(imageSize).every((point) => pointInPolygon(subtract(point, candidate), outline))) {
        return candidate;
    }
    return fallback;
}

class HatTile {
    readonly shape = hatOutline;

    polygons(transform: Affine): Coord[][] {
        return [this.shape.map((point) => transPt(transform, point))];
    }
}

class MetaTile {
    readonly children: Array<{transform: Affine; geom: HatTile | MetaTile}> = [];

    constructor(
        public shape: Coord[],
        public width: number,
    ) {}

    addChild(transform: Affine, geom: HatTile | MetaTile) {
        this.children.push({transform, geom});
    }

    evalChild(child: number, point: number) {
        return transPt(this.children[child].transform, this.children[child].geom.shape[point]);
    }

    polygons(transform: Affine): Coord[][] {
        return this.children.flatMap((child) => child.geom.polygons(mul(transform, child.transform)));
    }

    recentre() {
        const center = averagePoint(this.shape);
        const shift = {x: -center.x, y: -center.y};
        const translation = ttrans(shift.x, shift.y);
        this.shape = this.shape.map((point) => add(point, shift));
        for (const child of this.children) {
            child.transform = mul(translation, child.transform);
        }
    }
}

function initialMetatiles(): [MetaTile, MetaTile, MetaTile, MetaTile] {
    const h1Hat = new HatTile();
    const hHat = new HatTile();
    const tHat = new HatTile();
    const pHat = new HatTile();
    const fHat = new HatTile();

    const hInit = (() => {
        const outline = [
            pt(0, 0),
            pt(4, 0),
            pt(4.5, halfSqrt3),
            pt(2.5, 5 * halfSqrt3),
            pt(1.5, 5 * halfSqrt3),
            pt(-0.5, halfSqrt3),
        ];
        const meta = new MetaTile(outline, 2);
        meta.addChild(matchTwo(hatOutline[5], hatOutline[7], outline[5], outline[0]), hHat);
        meta.addChild(matchTwo(hatOutline[9], hatOutline[11], outline[1], outline[2]), hHat);
        meta.addChild(matchTwo(hatOutline[5], hatOutline[7], outline[3], outline[4]), hHat);
        meta.addChild(
            mul(ttrans(2.5, halfSqrt3), mul([-0.5, -halfSqrt3, 0, halfSqrt3, -0.5, 0], [0.5, 0, 0, 0, -0.5, 0])),
            h1Hat,
        );
        return meta;
    })();

    const tInit = (() => {
        const outline = [pt(0, 0), pt(3, 0), pt(1.5, 3 * halfSqrt3)];
        const meta = new MetaTile(outline, 2);
        meta.addChild([0.5, 0, 0.5, 0, 0.5, halfSqrt3], tHat);
        return meta;
    })();

    const pInit = (() => {
        const outline = [pt(0, 0), pt(4, 0), pt(3, 2 * halfSqrt3), pt(-1, 2 * halfSqrt3)];
        const meta = new MetaTile(outline, 2);
        meta.addChild([0.5, 0, 1.5, 0, 0.5, halfSqrt3], pHat);
        meta.addChild(
            mul(ttrans(0, 2 * halfSqrt3), mul([0.5, halfSqrt3, 0, -halfSqrt3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])),
            pHat,
        );
        return meta;
    })();

    const fInit = (() => {
        const outline = [pt(0, 0), pt(3, 0), pt(3.5, halfSqrt3), pt(3, 2 * halfSqrt3), pt(-1, 2 * halfSqrt3)];
        const meta = new MetaTile(outline, 2);
        meta.addChild([0.5, 0, 1.5, 0, 0.5, halfSqrt3], fHat);
        meta.addChild(
            mul(ttrans(0, 2 * halfSqrt3), mul([0.5, halfSqrt3, 0, -halfSqrt3, 0.5, 0], [0.5, 0, 0, 0, 0.5, 0])),
            fHat,
        );
        return meta;
    })();

    return [hInit, tInit, pInit, fInit];
}

function constructPatch(h: MetaTile, t: MetaTile, p: MetaTile, f: MetaTile) {
    const rules: Array<Array<number | string>> = [
        ['H'],
        [0, 0, 'P', 2],
        [1, 0, 'H', 2],
        [2, 0, 'P', 2],
        [3, 0, 'H', 2],
        [4, 4, 'P', 2],
        [0, 4, 'F', 3],
        [2, 4, 'F', 3],
        [4, 1, 3, 2, 'F', 0],
        [8, 3, 'H', 0],
        [9, 2, 'P', 0],
        [10, 2, 'H', 0],
        [11, 4, 'P', 2],
        [12, 0, 'H', 2],
        [13, 0, 'F', 3],
        [14, 2, 'F', 1],
        [15, 3, 'H', 4],
        [8, 2, 'F', 1],
        [17, 3, 'H', 0],
        [18, 2, 'P', 0],
        [19, 2, 'H', 2],
        [20, 4, 'F', 3],
        [20, 0, 'P', 2],
        [22, 0, 'H', 2],
        [23, 4, 'F', 3],
        [23, 0, 'F', 3],
        [16, 0, 'P', 2],
        [9, 4, 0, 2, 'T', 2],
        [4, 0, 'F', 3],
    ];
    const ret = new MetaTile([], h.width);
    const shapes = {H: h, T: t, P: p, F: f};

    for (const rule of rules) {
        if (rule.length === 1) {
            ret.addChild(ident, shapes[rule[0] as keyof typeof shapes]);
        } else if (rule.length === 4) {
            const sourceIndex = rule[0] as number;
            const sourcePoint = rule[1] as number;
            const nextShape = shapes[rule[2] as keyof typeof shapes];
            const nextPoint = rule[3] as number;
            const sourceChild = ret.children[sourceIndex];
            const sourcePolygon = sourceChild.geom.shape;
            const targetP = transPt(sourceChild.transform, sourcePolygon[(sourcePoint + 1) % sourcePolygon.length]);
            const targetQ = transPt(sourceChild.transform, sourcePolygon[sourcePoint]);
            ret.addChild(
                matchTwo(nextShape.shape[nextPoint], nextShape.shape[(nextPoint + 1) % nextShape.shape.length], targetP, targetQ),
                nextShape,
            );
        } else {
            const childP = ret.children[rule[0] as number];
            const childQ = ret.children[rule[2] as number];
            const targetP = transPt(childQ.transform, childQ.geom.shape[rule[3] as number]);
            const targetQ = transPt(childP.transform, childP.geom.shape[rule[1] as number]);
            const nextShape = shapes[rule[4] as keyof typeof shapes];
            const nextPoint = rule[5] as number;
            ret.addChild(
                matchTwo(nextShape.shape[nextPoint], nextShape.shape[(nextPoint + 1) % nextShape.shape.length], targetP, targetQ),
                nextShape,
            );
        }
    }
    return ret;
}

function constructMetatiles(patch: MetaTile): [MetaTile, MetaTile, MetaTile, MetaTile] {
    const bps1 = patch.evalChild(8, 2);
    const bps2 = patch.evalChild(21, 2);
    const rbps = transPt(rotAbout(bps1, -2 * Math.PI / 3), bps2);
    const p72 = patch.evalChild(7, 2);
    const p252 = patch.evalChild(25, 2);
    const llc = intersect(bps1, rbps, patch.evalChild(6, 2), p72);
    let w = subtract(patch.evalChild(6, 2), llc);
    const newHOutline = [llc, bps1];
    w = transPt(trot(-Math.PI / 3), w);
    newHOutline.push(add(newHOutline[1], w));
    newHOutline.push(patch.evalChild(14, 2));
    w = transPt(trot(-Math.PI / 3), w);
    newHOutline.push(subtract(newHOutline[3], w));
    newHOutline.push(patch.evalChild(6, 2));
    const newH = new MetaTile(newHOutline, patch.width * 2);
    for (const child of [0, 9, 16, 27, 26, 6, 1, 8, 10, 15]) {
        newH.addChild(patch.children[child].transform, patch.children[child].geom);
    }

    const newPOutline = [p72, add(p72, subtract(bps1, llc)), bps1, llc];
    const newP = new MetaTile(newPOutline, patch.width * 2);
    for (const child of [7, 2, 3, 4, 28]) {
        newP.addChild(patch.children[child].transform, patch.children[child].geom);
    }

    const newFOutline = [bps2, patch.evalChild(24, 2), patch.evalChild(25, 0), p252, add(p252, subtract(llc, bps1))];
    const newF = new MetaTile(newFOutline, patch.width * 2);
    for (const child of [21, 20, 22, 23, 24, 25]) {
        newF.addChild(patch.children[child].transform, patch.children[child].geom);
    }

    const aaa = newHOutline[2];
    const bbb = add(newHOutline[1], subtract(newHOutline[4], newHOutline[5]));
    const ccc = transPt(rotAbout(bbb, -Math.PI / 3), aaa);
    const newT = new MetaTile([bbb, ccc, aaa], patch.width * 2);
    newT.addChild(patch.children[11].transform, patch.children[11].geom);

    newH.recentre();
    newP.recentre();
    newF.recentre();
    newT.recentre();
    return [newH, newT, newP, newF];
}

function hexPt(x: number, y: number): Coord {
    return pt(x + 0.5 * y, halfSqrt3 * y);
}

function pt(x: number, y: number): Coord {
    return {x, y};
}

function inv(transform: Affine): Affine {
    const det = transform[0] * transform[4] - transform[1] * transform[3];
    return [
        transform[4] / det,
        -transform[1] / det,
        (transform[1] * transform[5] - transform[2] * transform[4]) / det,
        -transform[3] / det,
        transform[0] / det,
        (transform[2] * transform[3] - transform[0] * transform[5]) / det,
    ];
}

function mul(a: Affine, b: Affine): Affine {
    return [
        a[0] * b[0] + a[1] * b[3],
        a[0] * b[1] + a[1] * b[4],
        a[0] * b[2] + a[1] * b[5] + a[2],
        a[3] * b[0] + a[4] * b[3],
        a[3] * b[1] + a[4] * b[4],
        a[3] * b[2] + a[4] * b[5] + a[5],
    ];
}

function trot(angle: number): Affine {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return [cos, -sin, 0, sin, cos, 0];
}

function ttrans(tx: number, ty: number): Affine {
    return [1, 0, tx, 0, 1, ty];
}

function rotAbout(point: Coord, angle: number): Affine {
    return mul(ttrans(point.x, point.y), mul(trot(angle), ttrans(-point.x, -point.y)));
}

function transPt(transform: Affine, point: Coord): Coord {
    return {
        x: transform[0] * point.x + transform[1] * point.y + transform[2],
        y: transform[3] * point.x + transform[4] * point.y + transform[5],
    };
}

function matchSeg(p: Coord, q: Coord): Affine {
    return [q.x - p.x, p.y - q.y, p.x, q.y - p.y, q.x - p.x, p.y];
}

function matchTwo(p1: Coord, q1: Coord, p2: Coord, q2: Coord): Affine {
    return mul(matchSeg(p2, q2), inv(matchSeg(p1, q1)));
}

function intersect(p1: Coord, q1: Coord, p2: Coord, q2: Coord): Coord {
    const d = (q2.y - p2.y) * (q1.x - p1.x) - (q2.x - p2.x) * (q1.y - p1.y);
    const ua = ((q2.x - p2.x) * (p1.y - p2.y) - (q2.y - p2.y) * (p1.x - p2.x)) / d;
    return {
        x: p1.x + ua * (q1.x - p1.x),
        y: p1.y + ua * (q1.y - p1.y),
    };
}

function clipPolygonToRect(polygon: Coord[], size: {width: number; height: number}) {
    return clipRight(
        clipBottom(clipLeft(clipTop(polygon, 0), 0), size.height),
        size.width,
    );
}

function clipTop(polygon: Coord[], top: number) {
    return clipToBoundary(polygon, (point) => point.y >= top, (a, b) => {
        const t = (top - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: top};
    });
}

function clipBottom(polygon: Coord[], bottom: number) {
    return clipToBoundary(polygon, (point) => point.y <= bottom, (a, b) => {
        const t = (bottom - a.y) / (b.y - a.y);
        return {x: a.x + (b.x - a.x) * t, y: bottom};
    });
}

function clipLeft(polygon: Coord[], left: number) {
    return clipToBoundary(polygon, (point) => point.x >= left, (a, b) => {
        const t = (left - a.x) / (b.x - a.x);
        return {x: left, y: a.y + (b.y - a.y) * t};
    });
}

function clipRight(polygon: Coord[], right: number) {
    return clipToBoundary(polygon, (point) => point.x <= right, (a, b) => {
        const t = (right - a.x) / (b.x - a.x);
        return {x: right, y: a.y + (b.y - a.y) * t};
    });
}

function clipToBoundary(
    polygon: Coord[],
    inside: (point: Coord) => boolean,
    intersection: (a: Coord, b: Coord) => Coord,
) {
    const result: Coord[] = [];
    for (let index = 0; index < polygon.length; index++) {
        const current = polygon[index];
        const previous = polygon[(index + polygon.length - 1) % polygon.length];
        const currentInside = inside(current);
        const previousInside = inside(previous);
        if (currentInside !== previousInside) result.push(intersection(previous, current));
        if (currentInside) result.push(current);
    }
    return result;
}

function boundsForPolygon(polygon: Coord[]): Bounds {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const point of polygon) {
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
    }
    return {left, top, width: right - left, height: bottom - top};
}

function polygonArea(points: Coord[]) {
    let area = 0;
    for (let index = 0; index < points.length; index++) {
        const current = points[index];
        const next = points[(index + 1) % points.length];
        area += current.x * next.y - next.x * current.y;
    }
    return Math.abs(area) / 2;
}

function averagePoint(points: Coord[]) {
    const sum = points.reduce((total, point) => add(total, point), {x: 0, y: 0});
    return {x: sum.x / points.length, y: sum.y / points.length};
}

function imageRectCorners(size: {width: number; height: number}) {
    return [
        {x: 0, y: 0},
        {x: size.width, y: 0},
        {x: size.width, y: size.height},
        {x: 0, y: size.height},
    ];
}

function pointInPolygon(point: Coord, polygon: Coord[]) {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const a = polygon[index];
        const b = polygon[previous];
        if ((a.y > point.y) !== (b.y > point.y)) {
            const x = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
            if (point.x < x) inside = !inside;
        }
    }
    return inside;
}

function countDistance(actual: number, desired: number) {
    return Math.abs(actual - desired) / desired;
}

function clamp(value: number, min: number, max: number) {
    return Math.max(min, Math.min(max, value));
}

function add(a: Coord, b: Coord): Coord {
    return {x: a.x + b.x, y: a.y + b.y};
}

function subtract(a: Coord, b: Coord): Coord {
    return {x: a.x - b.x, y: a.y - b.y};
}
