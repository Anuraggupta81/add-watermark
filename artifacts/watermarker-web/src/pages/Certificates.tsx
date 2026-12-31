import { useEffect, useRef, useState } from 'react';
import { downloadBlob } from '@/lib/downloads';

// Certificates: upload a draft, the company logo and the director's signature,
// place the fields by dragging them, upload a student CSV, then generate every
// certificate at once and download them. Admins only; the API enforces this too.

const SESSION_KEY = 'watermarker-web-session';

type FieldKind = 'text' | 'logo' | 'signature';
type Field = {
  key: string;
  kind: FieldKind;
  x: number;
  y: number;
  w?: number;
  h?: number;
  size?: number;
  color?: string;
  align?: 'left' | 'center' | 'right';
};
type ProjectSummary = {
  id: number;
  title: string;
  directorName: string | null;
  draftMime: string | null;
  draftWidth: number | null;
  draftHeight: number | null;
  hasLogo: boolean;
  hasSignature: boolean;
  fields: Field[];
  createdAt: string;
};
type ProjectDetail = {
  id: number;
  title: string;
  directorName: string | null;
  courseName: string | null;
  certificateDate: string | null;
  draft: { base64: string; mime: string; width: number; height: number } | null;
  logo: { base64: string; mime: string } | null;
  signature: { base64: string; mime: string } | null;
  fields: Field[];
  recipientCount: number;
  generatedCount: number;
};
type Recipient = { id: number; rowNumber: number; fullName: string; status: 'pending' | 'generated' };

class ApiProblem extends Error {}

function token(): string {
  const raw = sessionStorage.getItem(SESSION_KEY);
  return raw ? (JSON.parse(raw) as { token: string }).token : '';
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { Authorization: `Bearer ${token()}` };
  if (init.body && !(init.body instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new ApiProblem(body.error ?? 'The request could not be completed. Try again.');
  }
  return (await response.json()) as T;
}

// Reads a file as base64 (without the data: prefix) and its pixel size, when it is an image.
function readImage(file: File): Promise<{ base64: string; mime: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const image = new Image();
      image.onload = () =>
        resolve({
          base64: dataUrl.split(',')[1],
          mime: file.type,
          width: image.naturalWidth,
          height: image.naturalHeight,
        });
      image.onerror = () => reject(new Error('The image could not be read.'));
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

const PRESET_FIELDS: { key: string; label: string; kind: FieldKind }[] = [
  { key: 'name', label: 'Student name', kind: 'text' },
  { key: 'director', label: 'Director name', kind: 'text' },
  { key: 'course', label: 'Course name', kind: 'text' },
  { key: 'date', label: 'Date', kind: 'text' },
  { key: 'logo', label: 'Company logo', kind: 'logo' },
  { key: 'signature', label: 'Director signature', kind: 'signature' },
];

export default function CertificatesPage() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');

  const loadProjects = async () => setProjects(await api<ProjectSummary[]>('/api/certificates'));

  useEffect(() => {
    loadProjects().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load certificates.'));
  }, []);

  const createProject = async () => {
    setError(null);
    try {
      const created = await api<{ id: number }>('/api/certificates', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle }),
      });
      setNewTitle('');
      await loadProjects();
      setOpenId(created.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The certificate could not be created.');
    }
  };

  if (openId !== null) {
    return (
      <ProjectEditor
        id={openId}
        onBack={() => {
          setOpenId(null);
          void loadProjects();
        }}
      />
    );
  }

  return (
    <main className="content" style={{ maxWidth: 900 }}>
      <h1 className="auth-heading" style={{ fontSize: 28 }}>Certificates</h1>
      <p className="inline-meta">Create a certificate, upload the draft and the student list, then generate every certificate at once.</p>
      {error ? <div className="error-surface" role="alert"><p>{error}</p></div> : null}
      <section className="panel" style={{ marginTop: 20, padding: 20 }}>
        <label className="field-label" htmlFor="cert-title">New certificate</label>
        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <input id="cert-title" className="input-field" value={newTitle} maxLength={120} placeholder="e.g. Welding Level 1 – December 2026" onChange={(e) => setNewTitle(e.currentTarget.value)} />
          <button className="primary-btn" type="button" disabled={!newTitle.trim()} onClick={() => void createProject()}>Create</button>
        </div>
      </section>
      <section className="panel" style={{ marginTop: 20, padding: 20 }}>
        {projects === null ? <p>Loading…</p> : projects.length === 0 ? <p>No certificates yet.</p> : (
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 10 }}>
            {projects.map((project) => (
              <li key={project.id}>
                <button className="secondary-btn" type="button" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpenId(project.id)}>
                  <strong>{project.title}</strong>
                  <span className="inline-meta" style={{ marginLeft: 10 }}>
                    {project.draftMime ? 'Draft uploaded' : 'No draft yet'} · {project.hasSignature ? 'signature' : 'no signature'} · {project.hasLogo ? 'logo' : 'no logo'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function ProjectEditor({ id, onBack }: { id: number; onBack: () => void }) {
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [title, setTitle] = useState('');
  const [director, setDirector] = useState('');
  const [courseName, setCourseName] = useState('');
  const [certificateDate, setCertificateDate] = useState('');
  const [fields, setFields] = useState<Field[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [customKey, setCustomKey] = useState('');
  const [listMode, setListMode] = useState<'names' | 'csv'>('names');
  const [namesText, setNamesText] = useState('');
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasHeight, setCanvasHeight] = useState(400);

  const load = async () => {
    const [project, students] = await Promise.all([
      api<ProjectDetail>(`/api/certificates/${id}`),
      api<Recipient[]>(`/api/certificates/${id}/recipients`),
    ]);
    setDetail(project);
    setTitle(project.title);
    setDirector(project.directorName ?? '');
    setCourseName(project.courseName ?? '');
    setCertificateDate(project.certificateDate ?? '');
    setFields(project.fields);
    setRecipients(students);
  };

  useEffect(() => {
    load().catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open this certificate.'));
  }, [id]);

  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => setCanvasHeight(node.clientHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, [detail?.draft?.base64]);

  const run = async (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await action();
      if (success) setMessage(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const saveDetails = () => run(async () => {
    await api(`/api/certificates/${id}`, { method: 'PUT', body: JSON.stringify({ title, directorName: director || null, courseName: courseName || null, certificateDate: certificateDate || null }) });
    await load();
  }, 'Details saved.');

  const saveFields = () => run(async () => {
    await api(`/api/certificates/${id}`, { method: 'PUT', body: JSON.stringify({ fields }) });
    await load();
  }, 'Field positions saved.');

  const uploadDraft = (file: File | undefined) => {
    if (!file) return;
    run(async () => {
      const image = await readImage(file);
      await api(`/api/certificates/${id}`, { method: 'PUT', body: JSON.stringify({ draft: image }) });
      await load();
    }, 'Draft uploaded.');
  };

  const uploadImage = (kind: 'logo' | 'signature', file: File | undefined) => {
    if (!file) return;
    run(async () => {
      const image = await readImage(file);
      await api(`/api/certificates/${id}`, { method: 'PUT', body: JSON.stringify({ [kind]: { base64: image.base64, mime: image.mime } }) });
      await load();
    }, kind === 'logo' ? 'Logo uploaded.' : 'Signature uploaded.');
  };

  const removeImage = (kind: 'logo' | 'signature') => run(async () => {
    await api(`/api/certificates/${id}`, { method: 'PUT', body: JSON.stringify({ [kind]: null }) });
    await load();
  }, 'Removed.');

  const uploadCsv = (file: File | undefined) => {
    if (!file) return;
    run(async () => {
      const csv = await file.text();
      const result = await api<{ count: number }>(`/api/certificates/${id}/recipients`, { method: 'POST', body: JSON.stringify({ csv }) });
      await load();
      setMessage(`${result.count} students uploaded. This replaces the previous list.`);
    });
  };

  const saveNames = () => run(async () => {
    const result = await api<{ count: number }>(`/api/certificates/${id}/recipients`, { method: 'POST', body: JSON.stringify({ names: namesText }) });
    setNamesText('');
    await load();
    setMessage(`${result.count} students saved. This replaces the previous list.`);
  });

  const generateAll = () => run(async () => {
    const response = await fetch(`/api/certificates/${id}/generate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token()}` },
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      throw new ApiProblem(body.error ?? 'The certificates could not be generated.');
    }
    const blob = await response.blob();
    downloadBlob(blob, `${title || 'certificates'} - certificates.zip`);
    await load();
  }, 'Certificates generated. The ZIP has been downloaded.');

  const downloadOne = (recipient: Recipient) => run(async () => {
    const response = await fetch(`/api/certificates/${id}/recipients/${recipient.id}/pdf`, {
      headers: { Authorization: `Bearer ${token()}` },
    });
    if (!response.ok) throw new ApiProblem('The certificate could not be downloaded.');
    downloadBlob(await response.blob(), `${recipient.fullName}.pdf`);
    await load();
  });

  // Field placement

  const addField = (key: string, kind: FieldKind) => {
    if (fields.some((f) => f.key === key && f.kind === kind)) {
      setError('That field is already on the certificate.');
      return;
    }
    const next: Field = kind === 'text'
      ? { key, kind, x: 0.5, y: 0.5, size: 0.04, color: '#1a1a1a', align: 'center' }
      : { key, kind, x: 0.05, y: 0.05, w: 0.15, h: 0.12 };
    setFields([...fields, next]);
    setSelected(fields.length);
  };

  const updateSelected = (changes: Partial<Field>) => {
    if (selected === null) return;
    setFields(fields.map((f, i) => (i === selected ? { ...f, ...changes } : f)));
  };

  const dragStart = (index: number, event: React.PointerEvent<HTMLDivElement>) => {
    const box = canvasRef.current?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault();
    setSelected(index);
    const move = (moveEvent: PointerEvent) => {
      const x = Math.min(1, Math.max(0, (moveEvent.clientX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (moveEvent.clientY - box.top) / box.height));
      setFields((current) => current.map((f, i) => (i === index ? { ...f, x, y } : f)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const draft = detail?.draft ?? null;
  const aspect = draft ? draft.height / draft.width : 0.7;
  const selectedField = selected !== null ? fields[selected] : null;

  const previewText = (field: Field) => {
    if (field.key === 'name') return 'Student name';
    if (field.key === 'director') return director || 'Director name';
    if (field.key === 'course') return courseName || 'Course name';
    if (field.key === 'date') return certificateDate || 'Date';
    return `[${field.key}]`;
  };

  return (
    <main className="content" style={{ maxWidth: 1100 }}>
      <button className="secondary-btn" type="button" onClick={onBack}>← All certificates</button>
      <h1 className="auth-heading" style={{ fontSize: 26, marginTop: 12 }}>{title || 'Certificate'}</h1>
      {error ? <div className="error-surface" role="alert"><p>{error}</p></div> : null}
      {message ? <div className="panel" role="status" style={{ padding: 12, marginTop: 10 }}><p>{message}</p></div> : null}
      {!detail ? <p>Loading…</p> : (
        <div className="cert-layout">
          <div>
            <section className="panel" style={{ padding: 16 }}>
              <div ref={canvasRef} style={{ position: 'relative', width: '100%', aspectRatio: `${draft?.width ?? 1000} / ${draft?.height ?? 700}`, background: '#f7f3ee', border: '1px solid #d9cfc5', overflow: 'hidden', userSelect: 'none' }}>
                {draft ? <img src={`data:${draft.mime};base64,${draft.base64}`} alt="Certificate draft" draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill' }} /> : <p style={{ padding: 20 }}>Upload a draft certificate to start.</p>}
                {draft ? fields.map((field, index) => {
                  const isSelected = selected === index;
                  const common = { position: 'absolute' as const, left: `${field.x * 100}%`, top: `${field.y * 100}%`, cursor: 'grab', outline: isSelected ? '2px solid #c4453b' : '1px dashed #8a7f75', background: isSelected ? 'rgba(196,69,59,0.08)' : 'transparent', touchAction: 'none' };
                  if (field.kind === 'text') {
                    const size = (field.size ?? 0.04) * canvasHeight;
                    const transform = field.align === 'center' ? 'translateX(-50%)' : field.align === 'right' ? 'translateX(-100%)' : 'none';
                    return <div key={index} onPointerDown={(e) => dragStart(index, e)} style={{ ...common, transform, fontSize: size, lineHeight: 1, color: field.color ?? '#000', whiteSpace: 'nowrap', padding: '2px 4px', textAlign: field.align ?? 'left' }}>{previewText(field)}</div>;
                  }
                  return <div key={index} onPointerDown={(e) => dragStart(index, e)} style={{ ...common, width: `${(field.w ?? 0.15) * 100}%`, height: `${(field.h ?? 0.12) * 100}%`, display: 'grid', placeItems: 'center', fontSize: 12, color: '#6b5d52' }}>{field.kind === 'logo' ? 'Logo' : 'Signature'}</div>;
                }) : null}
              </div>
              <p className="inline-meta" style={{ marginTop: 8 }}>Drag each field to where it should print on every certificate. Select a field to change its size, alignment or colour.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                {PRESET_FIELDS.map((preset) => (
                  <button key={`${preset.kind}-${preset.key}`} className="secondary-btn" type="button" disabled={!draft} onClick={() => addField(preset.key, preset.kind)}>+ {preset.label}</button>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input className="input-field" placeholder="Other CSV column, e.g. grade" value={customKey} maxLength={64} onChange={(e) => setCustomKey(e.currentTarget.value)} />
                <button className="secondary-btn" type="button" disabled={!draft || !customKey.trim()} onClick={() => { addField(customKey.trim().toLowerCase(), 'text'); setCustomKey(''); }}>+ Add CSV field</button>
              </div>
              {selectedField ? (
                <div className="panel" style={{ padding: 12, marginTop: 12, display: 'grid', gap: 8 }}>
                  <strong>{selectedField.key} ({selectedField.kind})</strong>
                  {selectedField.kind === 'text' ? (
                    <>
                      <label className="field-label">Size (% of certificate height)
                        <input type="range" min={1} max={15} step={0.5} value={(selectedField.size ?? 0.04) * 100} onChange={(e) => updateSelected({ size: Number(e.currentTarget.value) / 100 })} />
                      </label>
                      <label className="field-label">Alignment
                        <select className="input-field" value={selectedField.align ?? 'center'} onChange={(e) => updateSelected({ align: e.currentTarget.value as Field['align'] })}>
                          <option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option>
                        </select>
                      </label>
                      <label className="field-label">Colour
                        <input type="color" value={selectedField.color ?? '#1a1a1a'} onChange={(e) => updateSelected({ color: e.currentTarget.value })} />
                      </label>
                    </>
                  ) : (
                    <>
                      <label className="field-label">Width (% of certificate)
                        <input type="range" min={3} max={50} value={(selectedField.w ?? 0.15) * 100} onChange={(e) => updateSelected({ w: Number(e.currentTarget.value) / 100 })} />
                      </label>
                      <label className="field-label">Height (% of certificate)
                        <input type="range" min={3} max={50} value={(selectedField.h ?? 0.12) * 100} onChange={(e) => updateSelected({ h: Number(e.currentTarget.value) / 100 })} />
                      </label>
                    </>
                  )}
                  <button className="secondary-btn" type="button" onClick={() => { setFields(fields.filter((_, i) => i !== selected)); setSelected(null); }}>Remove this field</button>
                </div>
              ) : null}
              <button className="primary-btn" type="button" disabled={busy || !draft} style={{ marginTop: 12 }} onClick={() => void saveFields()}>Save field positions</button>
            </section>
          </div>

          <aside style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
            <section className="panel" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <strong>1. Details</strong>
              <label className="field-label">Certificate title
                <input className="input-field" value={title} maxLength={120} onChange={(e) => setTitle(e.currentTarget.value)} />
              </label>
              <label className="field-label">Director's name
                <input className="input-field" value={director} maxLength={120} onChange={(e) => setDirector(e.currentTarget.value)} />
              </label>
              <label className="field-label">Course name (same for every student)
                <input className="input-field" value={courseName} maxLength={120} placeholder="e.g. Welding Level 1" onChange={(e) => setCourseName(e.currentTarget.value)} />
              </label>
              <label className="field-label">Date (same for every student)
                <input className="input-field" value={certificateDate} maxLength={120} placeholder="e.g. 30 December 2026" onChange={(e) => setCertificateDate(e.currentTarget.value)} />
              </label>
              <button className="secondary-btn" type="button" disabled={busy} onClick={() => void saveDetails()}>Save details</button>
            </section>

            <section className="panel" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <strong>2. Files</strong>
              <label className="field-label">Draft certificate (PNG or JPEG)
                <input type="file" accept="image/png,image/jpeg" onChange={(e) => uploadDraft(e.currentTarget.files?.[0])} />
              </label>
              <label className="field-label">Company logo (PNG or JPEG)
                <input type="file" accept="image/png,image/jpeg" onChange={(e) => uploadImage('logo', e.currentTarget.files?.[0])} />
              </label>
              {detail.logo ? <button className="secondary-btn" type="button" onClick={() => void removeImage('logo')}>Remove logo</button> : null}
              <label className="field-label">Director's signature (PNG or JPEG)
                <input type="file" accept="image/png,image/jpeg" onChange={(e) => uploadImage('signature', e.currentTarget.files?.[0])} />
              </label>
              {detail.signature ? <button className="secondary-btn" type="button" onClick={() => void removeImage('signature')}>Remove signature</button> : null}
            </section>

            <section className="panel" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <strong>3. Students</strong>
              <div role="radiogroup" aria-label="How to enter students" style={{ display: 'flex', gap: 14 }}>
                <label><input type="radio" name="list-mode" checked={listMode === 'names'} onChange={() => setListMode('names')} /> Type names</label>
                <label><input type="radio" name="list-mode" checked={listMode === 'csv'} onChange={() => setListMode('csv')} /> Upload CSV</label>
              </div>
              {listMode === 'names' ? (
                <>
                  <label className="field-label" htmlFor="student-names">Student names, separated by semicolons</label>
                  <textarea id="student-names" className="input-field" rows={4} placeholder="Jane Smith; Raj Patel; Mick O'Brien" value={namesText} onChange={(e) => setNamesText(e.currentTarget.value)} />
                  <button className="secondary-btn" type="button" disabled={busy || !namesText.trim()} onClick={() => void saveNames()}>Save student list</button>
                </>
              ) : (
                <>
                  <p className="inline-meta">A CSV with a header row. It needs a column called <code>name</code>. Other columns can be placed on the certificate.</p>
                  <input type="file" accept=".csv,text/csv" onChange={(e) => uploadCsv(e.currentTarget.files?.[0])} />
                </>
              )}
              <p className="inline-meta">{recipients.length} students · {detail.generatedCount} generated</p>
              {recipients.length > 0 ? (
                <div style={{ maxHeight: 240, overflow: 'auto', display: 'grid', gap: 6 }}>
                  {recipients.map((recipient) => (
                    <div key={recipient.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                      <span>{recipient.rowNumber}. {recipient.fullName}</span>
                      <button className="secondary-btn" type="button" disabled={busy || !draft} onClick={() => void downloadOne(recipient)}>PDF</button>
                    </div>
                  ))}
                </div>
              ) : null}
            </section>

            <section className="panel" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <strong>4. Generate</strong>
              <p className="inline-meta">Creates one PDF per student and downloads them as a single ZIP to your computer.</p>
              <button className="primary-btn" type="button" disabled={busy || !draft || recipients.length === 0} onClick={() => void generateAll()}>
                {busy ? 'Working…' : `Generate ${recipients.length} certificates`}
              </button>
            </section>
          </aside>
        </div>
      )}
    </main>
  );
}

// Certificate generation: pick a certificate, check its students, and generate
// every certificate at once. Shown as its own tab for admins.
export function CertificateGenerationPage() {
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [students, setStudents] = useState<Recipient[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProjectSummary[]>('/api/certificates')
      .then((list) => {
        setProjects(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not load certificates.'));
  }, []);

  const loadSelected = async (id: number) => {
    const [project, list] = await Promise.all([
      api<ProjectDetail>(`/api/certificates/${id}`),
      api<Recipient[]>(`/api/certificates/${id}/recipients`),
    ]);
    setDetail(project);
    setStudents(list);
  };

  useEffect(() => {
    if (selectedId === null) return;
    setMessage(null);
    setError(null);
    loadSelected(selectedId).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not open this certificate.'));
  }, [selectedId]);

  const generateAll = async () => {
    if (selectedId === null || !detail) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/certificates/${selectedId}/generate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}` },
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        throw new ApiProblem(body.error ?? 'The certificates could not be generated.');
      }
      downloadBlob(await response.blob(), `${detail.title} - certificates.zip`);
      await loadSelected(selectedId);
      setMessage(`${students.length} certificates generated. The ZIP has been downloaded.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const ready = !!detail?.draft && students.length > 0;

  return (
    <main className="content" style={{ maxWidth: 800 }}>
      <h1 className="auth-heading" style={{ fontSize: 28 }}>Certificate generation</h1>
      <p className="inline-meta">Choose a certificate, check its students, then generate every certificate at once.</p>
      {error ? <div className="error-surface" role="alert"><p>{error}</p></div> : null}
      {message ? <div className="panel" role="status" style={{ padding: 12, marginTop: 10 }}><p>{message}</p></div> : null}
      {projects === null ? <p style={{ marginTop: 16 }}>Loading…</p> : projects.length === 0 ? (
        <section className="panel" style={{ marginTop: 16, padding: 20 }}><p>No certificates yet. Create one under Certificates first.</p></section>
      ) : (
        <section className="panel" style={{ marginTop: 16, padding: 20, display: 'grid', gap: 14 }}>
          <label className="field-label" htmlFor="gen-project">Certificate</label>
          <select id="gen-project" className="input-field" value={selectedId ?? ''} onChange={(e) => setSelectedId(Number(e.currentTarget.value))}>
            {projects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
          </select>
          {detail ? (
            <>
              <p>Draft: {detail.draft ? 'uploaded' : 'not uploaded yet'} · Students: {students.length} · Generated before: {detail.generatedCount}</p>
              {students.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 20, maxHeight: 200, overflow: 'auto' }}>
                  {students.map((student) => <li key={student.id}>{student.rowNumber}. {student.fullName}</li>)}
                </ul>
              ) : <p className="inline-meta">No students yet. Add the student list under Certificates.</p>}
              {!detail.draft ? <p className="inline-meta">Upload a draft under Certificates before generating.</p> : null}
              <button className="primary-btn" type="button" disabled={busy || !ready} onClick={() => void generateAll()}>
                {busy ? 'Generating…' : `Generate ${students.length} certificates and download`}
              </button>
            </>
          ) : <p>Loading…</p>}
        </section>
      )}
    </main>
  );
}
