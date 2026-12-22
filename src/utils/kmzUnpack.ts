import JSZip from 'jszip';

export async function extractKmlFromKmzBuffer(
  buffer: ArrayBuffer,
): Promise<{ kmlText: string; entryName: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const kmlEntries = Object.keys(zip.files).filter(
    (name) => !zip.files[name].dir && name.toLowerCase().endsWith('.kml'),
  );
  if (kmlEntries.length === 0) {
    throw new Error('No .kml file was found inside this KMZ archive.');
  }
  const preferred = kmlEntries.find((n) => n.toLowerCase().endsWith('doc.kml')) || kmlEntries[0];
  const kmlText = await zip.files[preferred].async('string');
  return { kmlText, entryName: preferred };
}

export async function extractKmlFromKmz(file: File): Promise<{ kmlText: string; entryName: string }> {
  const buffer = await file.arrayBuffer();
  return extractKmlFromKmzBuffer(buffer);
}
