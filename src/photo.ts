import { Image } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import * as ImageManipulator from 'expo-image-manipulator'
import * as ImagePicker from 'expo-image-picker'

const PHOTOS_DIR_NAME = 'photos'
const MAX_EDGE = 1600

function buildFileName(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`
}

function photosDir(): Directory {
  return new Directory(Paths.document, PHOTOS_DIR_NAME)
}

function computeTargetSize(width: number, height: number): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (longest <= MAX_EDGE) {
    return { width, height }
  }
  const scale = MAX_EDGE / longest
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  }
}

export async function pickImages(maxCount: number): Promise<string[]> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsMultipleSelection: true,
    selectionLimit: maxCount,
    quality: 1,
  })
  if (result.canceled || !result.assets) {
    return []
  }
  return result.assets.map((asset) => asset.uri)
}

export async function importPhoto(sourceUri: string): Promise<string> {
  const dir = photosDir()
  if (!dir.exists) {
    dir.create()
  }
  const target = new File(dir, buildFileName())
  let size: { width: number; height: number } | null = null
  try {
    size = await Image.getSize(sourceUri)
  } catch {
    size = null
  }
  const actions = size
    ? [{ resize: computeTargetSize(size.width, size.height) }]
    : []
  const compressed = await ImageManipulator.manipulateAsync(
    sourceUri,
    actions,
    { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG }
  )
  const temp = new File(compressed.uri)
  const bytes = await temp.bytes()
  if (!target.exists) {
    target.create()
  }
  await target.write(bytes)
  return target.uri
}

export async function importPhotos(sourceUris: string[]): Promise<string[]> {
  return Promise.all(sourceUris.map((uri) => importPhoto(uri)))
}

export async function removePhoto(storedPath: string): Promise<void> {
  const file = new File(storedPath)
  if (file.exists) {
    file.delete()
  }
}

export async function removePhotos(storedPaths: string[]): Promise<void> {
  for (const storedPath of storedPaths) {
    await removePhoto(storedPath)
  }
}

export async function clearPhotosDir(): Promise<void> {
  const dir = photosDir()
  if (dir.exists) {
    dir.delete()
  }
}
