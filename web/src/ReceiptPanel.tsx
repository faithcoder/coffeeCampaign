import { PhotoPicker } from './Brand';
import { useEffect, useRef, useState } from 'react';

export function ReceiptPanel({
  onBusy,
  onSubmitted,
  id,
  csrf,
  api,
}: {
  onBusy?: (busy: boolean) => void;
  onSubmitted?: () => void;
  id: string;
  csrf: string;
  api: import('./AdminShared').Api;
}) {
  const [status, setStatus] = useState(''),
    [error, setError] = useState('');
  const [file, setFile] = useState<File>(),
    [preview, setPreview] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const upload = useRef<XMLHttpRequest | null>(null);
  const path = `/redemptions/${id}`;
  useEffect(() => {
    let active = true;
    api(`${path}/receipt-status`)
      .then((data) => {
        if (active) setStatus(data.status);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      upload.current?.abort();
    };
  }, [path, api]);
  useEffect(() => {
    setPreview('');
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPreview(String(reader.result));
    reader.onerror = () => setError('Cannot read this photo. Choose another file.');
    reader.readAsDataURL(file);
    return () => reader.abort();
  }, [file]);
  function choose(photo?: File) {
    setError('');
    setPreview('');
    if (
      photo &&
      (photo.size > 10 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(photo.type))
    ) {
      setFile(undefined);
      setError('Choose a JPEG, PNG or WebP up to 10 MB. Convert HEIC photos to JPEG first.');
    } else setFile(photo);
  }
  function submit() {
    if (!file || upload.current) return;
    const body = new FormData();
    body.append('receipt', file);
    const request = new XMLHttpRequest();
    upload.current = request;
    onBusy?.(true);
    setProgress(0);
    setError('');
    request.open('POST', `/api${path}/receipts`);
    request.setRequestHeader('X-CSRF-Token', csrf);
    request.responseType = 'json';
    request.timeout = 60000;
    request.upload.onprogress = (e) => {
      if (e.lengthComputable) setProgress(Math.round((e.loaded / e.total) * 100));
    };
    request.onload = () => {
      if (request.status === 201) {
        setStatus('submitted');
        onSubmitted?.();
        setFile(undefined);
      } else setError(request.response?.message ?? 'Upload failed. Please try again.');
    };
    request.onerror = request.ontimeout = () =>
      setError('Upload interrupted. Check your connection and try again.');
    request.onloadend = () => {
      upload.current = null;
      setProgress(null);
      onBusy?.(false);
    };
    request.send(body);
  }
  const busy = progress !== null;
  return (
    <>
      <p>
        The voucher has been fully consumed.{' '}
        {status === 'approved' ? 'Receipt approved.' : 'Partner payout is held until receipt approval.'}
      </p>
      {status === 'submitted' && <p role="status">Receipt submitted for review.</p>}
      {status === 'rejected' && <p role="status">Receipt rejected. Contact support for review.</p>}
      {['disputed', 'resubmission_required'].includes(status) && (
        <p role="status">Receipt disputed. Submit a clearer photo showing the full bill and discount.</p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {(status === 'missing' || ['disputed', 'resubmission_required'].includes(status)) && (
        <>
          <PhotoPicker label="Upload receipt" disabled={busy} onPick={choose} />
          {preview && (
            <img src={preview} alt="Receipt preview" style={{ maxWidth: '100%', maxHeight: 320 }} />
          )}
          {busy && (
            <p role="status">
              <progress max={100} value={progress} aria-label="Receipt upload" />{' '}
              {progress === 100 ? 'Processing…' : `${progress}%`}
            </p>
          )}
          <button disabled={busy || !preview} onClick={submit}>
            {error && preview ? 'Retry upload' : 'Submit receipt'}
          </button>
        </>
      )}
    </>
  );
}
