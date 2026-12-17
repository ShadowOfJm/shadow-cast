import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `src/cardService.ts` 的孤儿回收契约补测（🟡7）。
 *
 * 这个模块是「删卡片 / 清扫孤儿」时唯一决定「哪些照片文件可以删」的地方。
 * 一旦引用检查退化，就会出现「一张卡片引用、另一张卡片正在用的照片被删成空白」，
 * 或「库读不出来却把整个 photos/ 当孤儿回收」的删库级事故。
 * cardService 依赖 database / photo（二者又拉 expo-*），所以用 vi.mock 换成可控假件，
 * 只盯模块自身的编排不变量。
 */

const mocks = vi.hoisted(() => ({
  listCardsWithParseIssues: vi.fn(),
  deleteCard: vi.fn(),
  clearAll: vi.fn(),
  clearPhotosDir: vi.fn(),
  listOrphanPhotoFiles: vi.fn(),
  moveToTrash: vi.fn(),
  purgeExpiredTrash: vi.fn(),
  removePhoto: vi.fn(),
  restoreFromTrash: vi.fn(),
  withPhotosBusyLock: vi.fn(),
}));

vi.mock('./database', () => ({
  listCardsWithParseIssues: mocks.listCardsWithParseIssues,
  deleteCard: mocks.deleteCard,
  clearAll: mocks.clearAll,
}));

vi.mock('./photo', () => ({
  clearPhotosDir: mocks.clearPhotosDir,
  listOrphanPhotoFiles: mocks.listOrphanPhotoFiles,
  moveToTrash: mocks.moveToTrash,
  purgeExpiredTrash: mocks.purgeExpiredTrash,
  removePhoto: mocks.removePhoto,
  restoreFromTrash: mocks.restoreFromTrash,
  withPhotosBusyLock: mocks.withPhotosBusyLock,
}));

import {
  clearAllWithPhotos,
  deleteCardWithPhotos,
  removePhotoIfUnreferenced,
  sweepOrphanPhotos,
} from './cardService';

function card(id: string, photoPaths: string[]) {
  return {
    id,
    date: '2026-12-15',
    weather: '晴',
    mood: '开心',
    location: '杭州',
    caption: '测试',
    template: 'minimal' as const,
    photoPaths,
    createdAt: 1,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listCardsWithParseIssues.mockReturnValue({ cards: [], unknownPhotoPathCardIds: [] });
  mocks.deleteCard.mockReturnValue(null);
  mocks.listOrphanPhotoFiles.mockReturnValue([]);
  mocks.moveToTrash.mockResolvedValue(true);
  mocks.purgeExpiredTrash.mockReturnValue(0);
  mocks.restoreFromTrash.mockResolvedValue(0);
  mocks.removePhoto.mockResolvedValue(undefined);
  mocks.clearPhotosDir.mockResolvedValue(undefined);
  mocks.withPhotosBusyLock.mockImplementation((action: () => unknown) => action());
});

describe('sweepOrphanPhotos 的闸门（孤儿回收）', () => {
  it('库里 0 张卡片时一个文件都不动', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({ cards: [], unknownPhotoPathCardIds: [] });

    expect(await sweepOrphanPhotos()).toBe(0);
    expect(mocks.listOrphanPhotoFiles).not.toHaveBeenCalled();
    expect(mocks.moveToTrash).not.toHaveBeenCalled();
    expect(mocks.restoreFromTrash).not.toHaveBeenCalled();
  });

  it('有卡片 photoPaths 解析失败（未知）时一个文件都不回收', async () => {
    // 有卡片但其中一张未知：不能判断任何文件是不是孤儿。
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('c1', ['a.jpg'])],
      unknownPhotoPathCardIds: ['c2'],
    });
    mocks.listOrphanPhotoFiles.mockReturnValue(['orphan.jpg']);

    expect(await sweepOrphanPhotos()).toBe(0);
    expectingNoFileOperations();
  });

  it('查库抛错时静默返回 0，绝不把整个目录当孤儿', async () => {
    mocks.listCardsWithParseIssues.mockImplementation(() => {
      throw new Error('db locked');
    });

    expect(await sweepOrphanPhotos()).toBe(0);
    expectingNoFileOperations();
  });

  it('正常时先还原再回收，最后清回收站，返回本次处理数', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('c1', ['keep.jpg'])],
      unknownPhotoPathCardIds: [],
    });
    mocks.listOrphanPhotoFiles.mockReturnValue(['orphan1.jpg', 'orphan2.jpg', 'blocked.jpg']);
    mocks.moveToTrash.mockImplementation(async (uri: string) => uri !== 'blocked.jpg');
    mocks.purgeExpiredTrash.mockReturnValue(1);

    expect(await sweepOrphanPhotos()).toBe(3); // 2 个移进回收站 + 1 个过期真删
    expect(mocks.restoreFromTrash).toHaveBeenCalledWith(['keep.jpg']);
    expect(mocks.moveToTrash).toHaveBeenCalledTimes(3);
    expect(mocks.purgeExpiredTrash).toHaveBeenCalledTimes(1);
  });

  it('传给 listOrphanPhotoFiles 的 unknownPhotoPaths 是 false（三道闸门都通过时）', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('c1', ['keep.jpg'])],
      unknownPhotoPathCardIds: [],
    });

    await sweepOrphanPhotos();
    expect(mocks.listOrphanPhotoFiles).toHaveBeenCalledWith(['keep.jpg'], {
      unknownPhotoPaths: false,
    });
  });
});

describe('deleteCardWithPhotos 的引用保护', () => {
  it('被另一张卡片引用的照片不删，只有独占的那张删', async () => {
    mocks.deleteCard.mockReturnValue(card('gone', ['shared.jpg', 'only.jpg']));
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('kept', ['shared.jpg'])],
      unknownPhotoPathCardIds: [],
    });

    expect(await deleteCardWithPhotos('gone')).toEqual(card('gone', ['shared.jpg', 'only.jpg']));
    expect(mocks.removePhoto).toHaveBeenCalledTimes(1);
    expect(mocks.removePhoto).toHaveBeenCalledWith('only.jpg');
  });

  it('有未知卡片时一张都不删（宁可多占磁盘也不赌）', async () => {
    mocks.deleteCard.mockReturnValue(card('gone', ['a.jpg', 'b.jpg']));
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('kept', ['z.jpg'])],
      unknownPhotoPathCardIds: ['unknown-card'],
    });

    await deleteCardWithPhotos('gone');
    expect(mocks.removePhoto).not.toHaveBeenCalled();
  });

  it('待删卡片里同一路径重复出现时只删一次', async () => {
    mocks.deleteCard.mockReturnValue(card('gone', ['dup.jpg', 'dup.jpg']));
    mocks.listCardsWithParseIssues.mockReturnValue({ cards: [], unknownPhotoPathCardIds: [] });

    await deleteCardWithPhotos('gone');
    expect(mocks.removePhoto).toHaveBeenCalledTimes(1);
  });

  it('卡片不存在时返回 null，不碰任何文件', async () => {
    mocks.deleteCard.mockReturnValue(null);

    expect(await deleteCardWithPhotos('missing')).toBeNull();
    expect(mocks.listCardsWithParseIssues).not.toHaveBeenCalled();
    expect(mocks.removePhoto).not.toHaveBeenCalled();
  });
});

describe('removePhotoIfUnreferenced', () => {
  it('仍被引用时不删', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('c1', ['p.jpg'])],
      unknownPhotoPathCardIds: [],
    });

    await removePhotoIfUnreferenced('p.jpg');
    expect(mocks.removePhoto).not.toHaveBeenCalled();
  });

  it('有未知卡片时不删', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [],
      unknownPhotoPathCardIds: ['unknown'],
    });

    await removePhotoIfUnreferenced('p.jpg');
    expect(mocks.removePhoto).not.toHaveBeenCalled();
  });

  it('没有任何引用时删除', async () => {
    mocks.listCardsWithParseIssues.mockReturnValue({
      cards: [card('c1', ['other.jpg'])],
      unknownPhotoPathCardIds: [],
    });

    await removePhotoIfUnreferenced('p.jpg');
    expect(mocks.removePhoto).toHaveBeenCalledWith('p.jpg');
  });
});

describe('clearAllWithPhotos', () => {
  it('先整目录删照片、成功后再清库', async () => {
    await clearAllWithPhotos();
    expect(mocks.clearAll).toHaveBeenCalledTimes(1);
    expect(mocks.clearPhotosDir).toHaveBeenCalledTimes(1);
    expect(mocks.clearPhotosDir.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.clearAll.mock.invocationCallOrder[0]
    );
  });

  it('删目录失败时不清库，数据原样保留', async () => {
    mocks.clearPhotosDir.mockRejectedValueOnce(new Error('文件被占用'));

    await expect(clearAllWithPhotos()).rejects.toThrow(/文件被占用/);
    expect(mocks.clearPhotosDir).toHaveBeenCalledTimes(1);
    expect(mocks.clearAll).not.toHaveBeenCalled();
  });
});

function expectingNoFileOperations() {
  expect(mocks.listOrphanPhotoFiles).not.toHaveBeenCalled();
  expect(mocks.restoreFromTrash).not.toHaveBeenCalled();
  expect(mocks.moveToTrash).not.toHaveBeenCalled();
  expect(mocks.purgeExpiredTrash).not.toHaveBeenCalled();
}
