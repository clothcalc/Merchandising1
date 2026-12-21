import Link from 'next/link';
import { ActionForm } from '@/components/forms/action-form';
import { TextField, TextAreaField, CheckboxField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { addDocumentVersionAction, uploadDocumentAction } from '@/app/actions/workflow';
import { listDocumentsForTarget, type DocumentTargetType, type DocumentView } from '@/lib/workflow/documents';
import { formatDateTime } from '@/lib/dates';

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

export async function DocumentsPanel({
  workspaceId,
  userId,
  targetType,
  targetId,
  canRead,
  canUpload,
  canUploadVersion,
  timezone = 'UTC',
  heading = 'Documents'
}: {
  workspaceId: string;
  userId: string;
  targetType: DocumentTargetType;
  targetId: string;
  canRead: boolean;
  canUpload: boolean;
  canUploadVersion: boolean;
  timezone?: string;
  heading?: string;
}) {
  let documents: DocumentView[] = [];
  if (canRead) {
    try {
      documents = await listDocumentsForTarget(userId, workspaceId, targetType, targetId);
    } catch {
      documents = [];
    }
  }
  return (
    <section className="gmms-card overflow-hidden">
      <div className="border-b border-line px-5 py-4 sm:px-6">
        <h2 className="font-display text-xl tracking-tight text-ink">{heading}</h2>
        <p className="mt-1 text-xs text-faint">Tech packs, artwork, measurement charts and supporting files linked to this record.</p>
      </div>
      <div className="space-y-4 p-5 sm:p-6">
        {!canRead ? (
          <p className="text-sm text-muted">You do not have permission to view documents on this record.</p>
        ) : documents.length === 0 ? (
          <p className="text-sm text-muted">No documents linked yet.</p>
        ) : (
          <ul className="divide-y divide-line/70 rounded-md border border-line">
            {documents.map((doc) => (
              <li key={doc.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {doc.title}
                      {doc.isConfidential ? <span className="ml-2 rounded-full border border-amber/30 bg-amberSoft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#6E4E14]">Confidential</span> : null}
                    </p>
                    <p className="mt-1 text-xs text-faint">
                      {doc.category} · {doc.versionCount} version{doc.versionCount === 1 ? '' : 's'}
                      {doc.latestVersion ? ' · ' + doc.latestVersion.fileName + ' (' + sizeLabel(doc.latestVersion.sizeBytes) + ')' : ''}
                      {' · updated '}{formatDateTime(doc.updatedAt, timezone)}
                    </p>
                    {doc.description ? <p className="mt-1 text-xs text-muted">{doc.description}</p> : null}
                  </div>
                  {doc.latestVersion ? (
                    <a
                      href={'/api/workspaces/' + workspaceId + '/documents/' + doc.id + '/download'}
                      className="gmms-button-secondary gmms-button-small"
                    >
                      Download v{doc.latestVersion.versionNo}
                    </a>
                  ) : null}
                </div>
                {canUploadVersion ? (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-ink">Upload a new version</summary>
                    <ActionForm action={addDocumentVersionAction.bind(null, workspaceId, doc.id)} className="mt-3 space-y-3">
                      <div>
                        <label htmlFor={'version-file-' + doc.id} className="gmms-label">File</label>
                        <input id={'version-file-' + doc.id} type="file" name="file" required className="gmms-input" />
                      </div>
                      <TextField name="changeNote" label="Change note" placeholder="What changed in this version?" />
                      <SubmitButton className="gmms-button-secondary gmms-button-small">Upload version</SubmitButton>
                    </ActionForm>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {canUpload ? (
          <details className="rounded-md border border-line bg-surface2/50 p-4" open={documents.length === 0}>
            <summary className="cursor-pointer text-sm font-semibold text-ink">Upload a document</summary>
            <ActionForm
              action={uploadDocumentAction.bind(null, workspaceId, targetType, targetId)}
              className="mt-4 space-y-4"
              encType="multipart/form-data"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField name="title" label="Document title" required placeholder="Tech pack, measurement chart…" />
                <TextField name="category" label="Category" required defaultValue="TECH_PACK" placeholder="TECH_PACK" />
              </div>
              <div>
                <label htmlFor={'upload-file-' + targetId} className="gmms-label">File (max 10 MB)</label>
                <input id={'upload-file-' + targetId} type="file" name="file" required className="gmms-input" />
              </div>
              <TextAreaField name="description" label="Description" rows={2} />
              <CheckboxField name="isConfidential" label="Confidential" description="Only roles with document access management and the uploader can view or download." />
              <SubmitButton>Upload document</SubmitButton>
            </ActionForm>
          </details>
        ) : null}
        {canRead ? (
          <p className="text-xs text-faint">
            Need to attach from elsewhere? <Link href={'/app/' + workspaceId + '/inquiries'} className="font-semibold text-ink underline-offset-4 hover:underline">Open an inquiry</Link>
          </p>
        ) : null}
      </div>
    </section>
  );
}
