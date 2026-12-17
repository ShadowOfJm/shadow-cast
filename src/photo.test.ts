import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `src/photo.ts` 的内容指纹去重契约补测（🟡7）。
 *
 * 导入去重是「先查目录、再写文件」，判重靠的是写进文件名的 64bit 指纹前缀
 * （h-<前16位>-<随机>.jpg）。要钉住的不变量：
 *   1. 落盘文件名里带指纹前缀；
 *   2. 同内容（同指纹）已存在时直接复用，不落第二份；
 *   3. 缩略图不算「已有原图」（否则卡片显示糊图）；
 *   4. 并发同指纹只落一份（in-flight 合并）；
 *   5. 指纹算不出来时退回随机命名、不阻断导入。
 * photo.ts 依赖 react-native / expo-*，vitest node 环境无法直接加载，
 * 故全部用 vi.mock 换成内存假件，只观察模块的编排行为。
 */

const S = vi.hoisted(() => {
  const state: {
    entries: { uri: string; parent: string }[];
    digests: Map<string, string | null>;
    digestBySource: Map<string, string | null>;
    counter: number;
    // Keep loose enough that the mock assignment passes `tsc --noEmit`; the
    // test's fake File only needs a `uri` on Directory-ish first arguments.
    FileCtor: new (a: any, b?: string) => any;
    DirectoryCtor: new (...parts: string[]) => any;
  } = {
    entries: [],
    digests: new Map(),
    digestBySource: new Map(),
    counter: 0,
    FileCtor: null as any,
    DirectoryCtor: null as any,
  };

  class Directory {
    uri: string;
    exists = true;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    create() {
      this.exists = true;
    }
    list() {
      // 用同一个 File 构造器，保证 photo.ts 里的 `entry instanceof File` 成立。
      return state.entries
        .filter((e) => e.parent === this.uri)
        .map((e) => new state.FileCtor(e.uri));
    }
    delete() {
      state.entries = state.entries.filter(
        (e) => e.parent !== this.uri && !e.uri.startsWith(this.uri + '/')
      );
    }
  }

  class File {
    uri: string;
    name: string;
    parent: string;
    constructor(a: string | Directory, b?: string) {
      if (typeof a !== 'string' && b !== undefined) {
        this.parent = a.uri;
        this.uri = `${a.uri}/${b}`;
        this.name = b;
      } else {
        this.uri = a as string;
        this.parent = this.uri.slice(0, this.uri.lastIndexOf('/'));
        this.name = this.uri.slice(this.uri.lastIndexOf('/') + 1);
      }
    }
    get exists() {
      return state.entries.some((e) => e.uri === this.uri);
    }
    create() {
      state.entries.push({ uri: this.uri, parent: this.parent });
    }
    delete() {
      state.entries = state.entries.filter((e) => e.uri !== this.uri);
    }
    async move(target: File) {
      const next = { uri: target.uri, parent: target.parent };
      // 真实 move(overwrite) 会把目标位置旧文件替换掉，只留一条；
      // 假件也必须如此，否则并发写同一缩略图会数出两份。
      state.entries = state.entries.filter(
        (e) => e.uri !== this.uri && e.uri !== target.uri
      );
      state.entries.push(next);
    }
    async copy(target: File) {
      state.entries.push({ uri: target.uri, parent: target.parent });
    }
    async digest(_algo: string): Promise<string | null> {
      return state.digests.get(this.uri) ?? null;
    }
    get lastModified() {
      return 0;
    }
  }

  state.FileCtor = File;
  state.DirectoryCtor = Directory;
  return state;
});

vi.mock('react-native', () => ({ Image: { getSize: vi.fn() } }));

vi.mock('expo-image-manipulator', () => ({
  manipulateAsync: vi.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));

vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: vi.fn(),
  MediaTypeOptions: { Images: 'Images' },
}));

vi.mock('expo-file-system', () => ({
  Directory: S.DirectoryCtor,
  File: S.FileCtor,
  Paths: { document: 'file://doc' },
}));

vi.mock('./photosDir', () => ({
  PHOTOS_DIR_NAME: 'photos',
  TRASH_DIR_NAME: '.trash',
  photosDir: () => new S.DirectoryCtor('file://doc', 'photos'),
  trashDir: () => new S.DirectoryCtor('file://doc', 'photos', '.trash'),
}));

import { Image } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import { importPhoto, importPhotos, markPhotosReady } from './photo';

const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

function photosEntries() {
  return S.entries.filter((e) => e.parent === 'file://doc/photos');
}

function originalHashes() {
  // 只数原图（排除 .thumb.jpg 缩略图），与 findExistingByDigest 的口径一致。
  return photosEntries()
    .map((e) => e.uri)
    .filter((uri) => !uri.endsWith('.thumb.jpg'));
}
beforeEach(() => {
  S.entries = [];
  S.digests.clear();
  S.digestBySource.clear();
  S.counter = 0;
  vi.clearAllMocks();
  (Image.getSize as ReturnType<typeof vi.fn>).mockResolvedValue({ width: 4000, height: 3000 });
  (ImageManipulator.manipulateAsync as ReturnType<typeof vi.fn>).mockImplementation(
    async (uri: string) => {
      const out = `cache://${uri}#${S.counter++}`;
      S.entries.push({ uri: out, parent: 'cache://' });
      S.digests.set(out, S.digestBySource.get(uri) ?? null);
      return { uri: out, width: 1200, height: 800 };
    }
  );
  markPhotosReady();
});

describe('importPhoto 指纹命名与去重', () => {
  it('落盘文件名带指纹前 16 位', async () => {
    S.digestBySource.set('src://one', DIGEST_A);
    const path = await importPhoto('src://one');

    expect(path).toContain(`h-${DIGEST_A.slice(0, 16)}-`);
    expect(path.endsWith('.jpg')).toBe(true);
    expect(photosEntries().filter((e) => e.uri === path)).toHaveLength(1);
  });

  it('同指纹已落盘时复用已有路径，不落第二份', async () => {
    S.digestBySource.set('src://a1', DIGEST_A);
    S.digestBySource.set('src://a2', DIGEST_A);
    const first = await importPhoto('src://a1');
    const second = await importPhoto('src://a2');

    expect(second).toBe(first);
    expect(originalHashes().filter((e) => e.startsWith('file://doc/photos/h-'))).toHaveLength(1);
  });

  it('不同指纹各落一份', async () => {
    S.digestBySource.set('src://a', DIGEST_A);
    S.digestBySource.set('src://b', DIGEST_B);
    const a = await importPhoto('src://a');
    const b = await importPhoto('src://b');

    expect(a).not.toBe(b);
    expect(originalHashes().filter((e) => e.startsWith('file://doc/photos/h-'))).toHaveLength(2);
  });

  it('缩略图不算已有原图：不会复用 h-<指纹>.thumb.jpg', async () => {
    // 预置一个与待导入指纹相同的缩略图（桩数据：直接进内存 entries）。
    S.entries.push({
      uri: `file://doc/photos/h-${DIGEST_A.slice(0, 16)}-old.thumb.jpg`,
      parent: 'file://doc/photos',
    });
    S.digestBySource.set('src://a', DIGEST_A);
    const path = await importPhoto('src://a');

    expect(path.endsWith('.thumb.jpg')).toBe(false);
    expect(path).toContain(`h-${DIGEST_A.slice(0, 16)}-`);
  });

  it('回收站里的同指纹文件不算已有原图（保留目录被跳过）', async () => {
    S.entries.push({
      uri: `file://doc/photos/.trash/h-${DIGEST_A.slice(0, 16)}-old.jpg`,
      parent: 'file://doc/photos/.trash',
    });
    S.digestBySource.set('src://a', DIGEST_A);
    const path = await importPhoto('src://a');

    expect(path.startsWith('file://doc/photos/.trash/')).toBe(false);
    expect(path).toContain(`h-${DIGEST_A.slice(0, 16)}-`);
  });

  it('指纹算不出来时退回随机命名，但仍成功落盘', async () => {
    S.digestBySource.set('src://nofingerprint', null);
    const path = await importPhoto('src://nofingerprint');

    expect(path.startsWith('file://doc/photos/')).toBe(true);
    expect(path).not.toContain('h-');
    expect(photosEntries().some((e) => e.uri === path)).toBe(true);
  });
});

describe('并发去重', () => {
  it('同指纹的两次并发导入只落一份、返回同一路径', async () => {
    S.digestBySource.set('src://c1', DIGEST_A);
    S.digestBySource.set('src://c2', DIGEST_A);

    const [a, b] = await Promise.all([importPhoto('src://c1'), importPhoto('src://c2')]);

    expect(a).toBe(b);
    expect(originalHashes().filter((e) => e.startsWith('file://doc/photos/h-'))).toHaveLength(1);
  });

  it('importPhotos 按内容路径去重，两张同内容只返回一条', async () => {
    S.digestBySource.set('src://p1', DIGEST_A);
    S.digestBySource.set('src://p2', DIGEST_A);

    const paths = await importPhotos(['src://p1', 'src://p2']);

    expect(paths).toHaveLength(1);
    expect(paths[0]).toContain(`h-${DIGEST_A.slice(0, 16)}-`);
  });

  it('importPhotos 先按源 uri 去重，重复的源只导一次', async () => {
    S.digestBySource.set('src://dup', DIGEST_B);
    const paths = await importPhotos(['src://dup', 'src://dup']);

    expect(paths).toHaveLength(1);
    expect(originalHashes().filter((e) => e.startsWith('file://doc/photos/h-'))).toHaveLength(1);
  });
});
