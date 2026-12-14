import { describe, expect, it } from 'vitest';

import {
  BACKUP_MAGIC,
  BACKUP_VERSION,
  HEADER_SIZE,
  decodeBackup,
  encodeBackup,
  type BackupCardEntry,
  type BackupManifest,
} from './backupFormat';

/**
 * 备份文件格式的用例。
 *
 * 这个格式是「用户唯一的数据副本」的载体，坏了就是永久丢数据，
 * 所以这里覆盖的是**每一个会让人误以为备份成功、实际把数据弄丢的分支**：
 * 魔数不对、版本不认识、长度越界、照片字节对不上。
 *
 * 注意本文件**只能** import `./backupFormat`（零依赖模块）：
 * vitest 是 node 环境，import expo-* 会在解析阶段就炸。
 */

function card(overrides: Partial<BackupCardEntry> = {}): BackupCardEntry {
  return {
    id: 'card-1',
    date: '2026-12-14',
    weather: '晴',
    mood: '开心',
    location: '杭州',
    caption: '今天很好',
    template: 'minimal',
    photoPaths: [],
    createdAt: 1734200000000,
    ...overrides,
  };
}

function manifest(overrides: Partial<BackupManifest> = {}): BackupManifest {
  return {
    version: BACKUP_VERSION,
    createdAt: 1734200000000,
    cards: [],
    photos: [],
    ...overrides,
  };
}

function bytesOf(text: string): Uint8Array {
  return new Uint8Array(Array.from(text, (ch) => ch.charCodeAt(0) & 0xff));
}

function concat(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

/** 手搓一个备份文件头，用来测各种坏文件。 */
function header(magic: string, version: number, manifestLength: number): Uint8Array {
  const out = new Uint8Array(HEADER_SIZE);
  for (let i = 0; i < magic.length; i += 1) {
    out[i] = magic.charCodeAt(i);
  }
  out[4] = version & 0xff;
  out[5] = (version >>> 8) & 0xff;
  out[8] = manifestLength & 0xff;
  out[9] = (manifestLength >>> 8) & 0xff;
  return out;
}

describe('encodeBackup / decodeBackup', () => {
  it('空备份往返：没有卡片也没有照片', () => {
    const original = manifest();
    const encoded = encodeBackup(original, new Map());
    const decoded = decodeBackup(encoded);
    expect(decoded.manifest.cards).toEqual([]);
    expect(decoded.manifest.photos).toEqual([]);
    expect(decoded.manifest.version).toBe(BACKUP_VERSION);
    expect(decoded.manifest.createdAt).toBe(original.createdAt);
    expect(decoded.photos.size).toBe(0);
  });

  it('文件头：魔数 + 版本 + 清单长度都是小端 uint32', () => {
    const encoded = encodeBackup(manifest(), new Map());
    expect(new TextDecoder('latin1').decode(encoded.subarray(0, 4))).toBe(BACKUP_MAGIC);
    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength);
    expect(view.getUint32(4, true)).toBe(BACKUP_VERSION);
    const manifestLength = view.getUint32(8, true);
    expect(manifestLength).toBe(encoded.length - HEADER_SIZE);
  });

  it('含照片往返：字节逐字节相等', () => {
    const photoA = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);
    const photoB = new Uint8Array([9, 8, 7, 0, 255]);
    const photos = new Map<string, Uint8Array>([
      ['a.jpg', photoA],
      ['b.jpg', photoB],
    ]);
    const original = manifest({
      cards: [card({ photoPaths: ['a.jpg', 'b.jpg'] })],
      photos: [
        { name: 'a.jpg', offset: 0, length: photoA.length },
        { name: 'b.jpg', offset: 0, length: photoB.length },
      ],
    });

    const decoded = decodeBackup(encodeBackup(original, photos));

    expect(decoded.photos.get('a.jpg')).toEqual(photoA);
    expect(decoded.photos.get('b.jpg')).toEqual(photoB);
    expect(decoded.manifest.photos).toEqual([
      { name: 'a.jpg', offset: 0, length: photoA.length },
      { name: 'b.jpg', offset: photoA.length, length: photoB.length },
    ]);
    expect(decoded.manifest.cards[0].photoPaths).toEqual(['a.jpg', 'b.jpg']);
  });

  it('卡片字段往返不变', () => {
    const original = card({
      id: 'abc-123',
      date: '2026-01-02',
      weather: '雨',
      mood: '平静',
      location: '上海',
      caption: '一句话',
      template: 'polaroid',
      photoPaths: ['p.jpg'],
      createdAt: 123,
    });
    const decoded = decodeBackup(
      encodeBackup(manifest({ cards: [original] }), new Map())
    );
    expect(decoded.manifest.cards[0]).toEqual(original);
  });

  it('文件名含非 ASCII（中文 / emoji）能原样往返', () => {
    const names = ['照片-中文.jpg', '😀-emoji.jpg', 'naïve-café.png'];
    const photos = new Map<string, Uint8Array>();
    for (const name of names) {
      photos.set(name, bytesOf(name));
    }
    const original = manifest({
      photos: names.map((name, index) => ({ name, offset: 0, length: 0 })),
    });
    const decoded = decodeBackup(encodeBackup(original, photos));
    expect(decoded.photos.size).toBe(names.length);
    for (const name of names) {
      expect(decoded.photos.get(name)).toEqual(photos.get(name));
    }
  });

  it('卡片正文里的中文 / emoji 也能原样往返', () => {
    const original = card({ caption: '今天 🌇 的云很好', location: '杭州·西湖' });
    const decoded = decodeBackup(
      encodeBackup(manifest({ cards: [original] }), new Map())
    );
    expect(decoded.manifest.cards[0].caption).toBe('今天 🌇 的云很好');
    expect(decoded.manifest.cards[0].location).toBe('杭州·西湖');
  });
});

describe('decodeBackup 的拒绝路径', () => {
  it('魔数不符', () => {
    const encoded = encodeBackup(manifest(), new Map());
    const broken = encoded.slice();
    broken[0] = 0x58; // 'X'
    expect(() => decodeBackup(broken)).toThrow(/魔数/);
  });

  it('文件头版本不认识', () => {
    const broken = concat(header('SCBK', BACKUP_VERSION + 1, 0));
    expect(() => decodeBackup(broken)).toThrow(/版本/);
  });

  it('清单里的版本不认识', () => {
    const manifestJson = JSON.stringify({ ...manifest(), version: 99 });
    const manifestBytes = new TextEncoder().encode(manifestJson);
    const broken = concat(header('SCBK', BACKUP_VERSION, manifestBytes.length), manifestBytes);
    expect(() => decodeBackup(broken)).toThrow(/版本/);
  });

  it('清单长度越界（声明比文件还长）', () => {
    const broken = concat(header('SCBK', BACKUP_VERSION, 9999), new Uint8Array([1, 2, 3]));
    expect(() => decodeBackup(broken)).toThrow(/越界/);
  });

  it('文件比文件头还短', () => {
    expect(() => decodeBackup(new Uint8Array([1, 2, 3]))).toThrow(/不完整/);
  });

  it('清单不是合法 JSON', () => {
    const manifestBytes = new TextEncoder().encode('{ this is not json ');
    const broken = concat(header('SCBK', BACKUP_VERSION, manifestBytes.length), manifestBytes);
    expect(() => decodeBackup(broken)).toThrow(/JSON/);
  });

  it('照片字节比清单声明的少', () => {
    const photo = new Uint8Array([1, 2, 3, 4]);
    const original = manifest({ photos: [{ name: 'a.jpg', offset: 0, length: photo.length }] });
    const encoded = encodeBackup(original, new Map([['a.jpg', photo]]));
    // 砍掉最后一个字节：照片区比声明的短
    expect(() => decodeBackup(encoded.subarray(0, encoded.length - 1))).toThrow(
      /照片|长度|不符/
    );
  });

  it('照片字节比清单声明的多', () => {
    const photo = new Uint8Array([1, 2, 3, 4]);
    const original = manifest({ photos: [{ name: 'a.jpg', offset: 0, length: photo.length }] });
    const encoded = encodeBackup(original, new Map([['a.jpg', photo]]));
    const longer = concat(encoded, new Uint8Array([9]));
    expect(() => decodeBackup(longer)).toThrow(/不符/);
  });

  it('照片长度声明为 0 但实际有字节', () => {
    const original = manifest({ photos: [{ name: 'a.jpg', offset: 0, length: 0 }] });
    const encoded = encodeBackup(original, new Map([['a.jpg', new Uint8Array([1, 2])]]));
    // encodeBackup 会按实际字节重算 length，所以这里手工构造一个「声明为 0」的版本
    const manifestJson = JSON.stringify({ ...original, photos: [{ name: 'a.jpg', offset: 0, length: 0 }] });
    const manifestBytes = new TextEncoder().encode(manifestJson);
    const broken = concat(header('SCBK', BACKUP_VERSION, manifestBytes.length), manifestBytes, new Uint8Array([1, 2]));
    expect(() => decodeBackup(broken)).toThrow(/不符/);
    expect(encoded.length).toBeGreaterThan(0);
  });

  it('清单结构不合法（cards 不是数组 / 字段类型不对）', () => {
    const badCards = new TextEncoder().encode(JSON.stringify({ ...manifest(), cards: 'nope' }));
    expect(() => decodeBackup(concat(header('SCBK', BACKUP_VERSION, badCards.length), badCards))).toThrow(
      /结构不合法/
    );

    const badField = new TextEncoder().encode(
      JSON.stringify({ ...manifest(), cards: [{ ...card(), createdAt: 'not a number' }] })
    );
    expect(() => decodeBackup(concat(header('SCBK', BACKUP_VERSION, badField.length), badField))).toThrow(
      /结构不合法/
    );
  });

  it('照片清单与字节不一致时编码阶段就报错', () => {
    const original = manifest({ photos: [{ name: 'a.jpg', offset: 0, length: 1 }] });
    // 清单说有 a.jpg，字节里没有
    expect(() => encodeBackup(original, new Map())).toThrow(/缺少照片字节/);
    // 字节里有 b.jpg，清单里没有
    expect(() => encodeBackup(manifest(), new Map([['b.jpg', new Uint8Array([1])]]))).toThrow(
      /不一致/
    );
  });
});
