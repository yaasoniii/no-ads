import { appsCoveredBy, pickerStartUri, statusesDocumentId, treeDocumentId } from '../statuses';

jest.mock('expo-file-system', () => ({ File: class {} }));
jest.mock('expo-media-library', () => ({}));
jest.mock('expo-sharing', () => ({}));

const tree = (path: string) =>
  `content://com.android.externalstorage.documents/tree/${encodeURIComponent(`primary:${path}`)}`;

describe('WhatsApp status folders', () => {
  it('opens the picker on the statuses folder', () => {
    expect(pickerStartUri('whatsapp')).toBe(
      'content://com.android.externalstorage.documents/document/primary%3AAndroid%2Fmedia%2Fcom.whatsapp%2FWhatsApp%2FMedia%2F.Statuses',
    );
    expect(pickerStartUri('business')).toContain('WhatsApp%20Business%2FMedia%2F.Statuses');
  });

  it('reads the granted folder from a tree URI', () => {
    expect(treeDocumentId(tree('Android/media/com.whatsapp'))).toBe('primary:Android/media/com.whatsapp');
    expect(treeDocumentId('content://media/external/images')).toBeNull();
  });

  it('finds the statuses folder in the granted folder or one above it', () => {
    const statuses = 'primary:Android/media/com.whatsapp/WhatsApp/Media/.Statuses';
    expect(statusesDocumentId(tree('Android/media/com.whatsapp/WhatsApp/Media/.Statuses'), 'whatsapp')).toBe(statuses);
    expect(statusesDocumentId(tree('Android/media/com.whatsapp/WhatsApp/Media'), 'whatsapp')).toBe(statuses);
    expect(statusesDocumentId(tree('Android/media'), 'whatsapp')).toBe(statuses);
  });

  it("refuses folders that don't contain it", () => {
    expect(statusesDocumentId(tree('Download'), 'whatsapp')).toBeNull();
    expect(statusesDocumentId(tree('Android/media/com.whatsapp.w4b'), 'whatsapp')).toBeNull();
    // A prefix of the name isn't a parent folder.
    expect(statusesDocumentId(tree('Android/media/com.what'), 'whatsapp')).toBeNull();
    // The whole storage root isn't something Android lets you grant, and we don't want it either.
    expect(statusesDocumentId(tree(''), 'whatsapp')).toBeNull();
  });

  it('knows which apps a grant covers', () => {
    expect(appsCoveredBy(tree('Android/media'))).toEqual(['whatsapp', 'business']);
    expect(appsCoveredBy(tree('Android/media/com.whatsapp.w4b/WhatsApp Business/Media/.Statuses'))).toEqual([
      'business',
    ]);
  });
});
