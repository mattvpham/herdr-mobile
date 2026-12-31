import { Directory, Paths } from "expo-file-system";

function clearCacheFolder(name: string) {
  try {
    const dir = new Directory(Paths.cache, name);
    if (dir.exists) dir.delete();
  } catch (e) {
    console.warn(`Couldn't clear ${name}: ${String(e)}`);
  }
}

/** Deletes the picker's copies of photos; they keep the location the photo was taken at. */
export const clearPickedPhotos = () => clearCacheFolder("ImagePicker");

let holds = 0;

/** Keeps the picker's copies until the returned function is called; the last one out deletes them. */
export function holdPickedPhotos(): () => void {
  holds++;
  return () => {
    if (--holds === 0) clearPickedPhotos();
  };
}

/** Deletes cached pictures from the user's machines. */
export const clearRemoteImages = () => clearCacheFolder("remote-images");
