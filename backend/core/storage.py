from django.core.files.storage import FileSystemStorage


class PrivateEmployeeImportStorage(FileSystemStorage):
    """Local private files accessed only through server-side storage operations."""

    def url(self, name):
        raise NotImplementedError('Employee import files have no public URL.')
