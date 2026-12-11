from django.core.exceptions import ValidationError
from apps.common.i18n import tr

MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB

ALLOWED_EXTENSIONS = {'jpg', 'jpeg', 'png', 'webp', 'pdf', 'heic', 'heif'}
HEIC_BRANDS = [b'heic', b'heix', b'hevc', b'heim', b'heis', b'mif1', b'msf1', b'miaf']

# File extension -> detected content kind it must carry.
EXTENSION_KIND = {
    'jpg': 'jpeg', 'jpeg': 'jpeg',
    'png': 'png',
    'webp': 'webp',
    'pdf': 'pdf',
    'heic': 'heic', 'heif': 'heic',
}
KIND_LABEL = {'jpeg': 'JPEG', 'png': 'PNG', 'webp': 'WebP', 'pdf': 'PDF', 'heic': 'HEIC'}


def detect_content_kind(initial_bytes: bytes) -> str | None:
    """Identifies the real file type from its leading bytes (never from the name)."""
    if initial_bytes.startswith(b'\xff\xd8\xff'):
        return 'jpeg'
    if initial_bytes.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if initial_bytes.startswith(b'RIFF') and initial_bytes[8:12] == b'WEBP':
        return 'webp'
    if initial_bytes.startswith(b'%PDF-'):
        return 'pdf'
    if len(initial_bytes) >= 12 and initial_bytes[4:8] == b'ftyp':
        if any(brand in initial_bytes[8:32] for brand in HEIC_BRANDS):
            return 'heic'
    return None


def validate_medical_document_file(uploaded_file):
    """
    Validates size, extension and binary magic header, and requires the header to match the
    extension (a PDF renamed .jpg, or a WAV renamed .webp, is rejected).
    Supports JPEG, PNG, WebP, PDF, and HEIC/HEIF images.
    """
    if uploaded_file.size > MAX_FILE_SIZE_BYTES:
        raise ValidationError(
            tr("File size exceeds maximum allowable limit of 10 MB. Your file is {0} MB.", format(uploaded_file.size / (1024 * 1024), '.1f'))
        )

    ext = uploaded_file.name.rsplit('.', 1)[-1].lower() if '.' in uploaded_file.name else ''
    if ext not in ALLOWED_EXTENSIONS:
        raise ValidationError(
            tr("Unsupported file extension '.{0}'. Supported formats are: JPEG, PNG, WebP, PDF, HEIC.", ext)
        )

    initial_bytes = uploaded_file.read(32)
    uploaded_file.seek(0)  # Rewind file pointer for downstream storage

    kind = detect_content_kind(initial_bytes)
    if kind is None:
        raise ValidationError(
            tr("Invalid or corrupted file content. File header does not match expected JPEG, PNG, WebP, PDF, or HEIC format.")
        )
    if kind != EXTENSION_KIND[ext]:
        raise ValidationError(
            tr("File content is {0} but the file is named '.{1}'. Please upload the original file.", KIND_LABEL[kind], ext)
        )
