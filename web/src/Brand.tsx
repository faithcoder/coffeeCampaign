import logo from './hosting-logo.svg?inline';
import { UploadCloud } from 'lucide-react';
import { useState } from 'react';

export function Logo() {
  return <img className="hostingLogo" src={logo} alt="hosting.com" width="1058" height="180" />;
}

export function Copyright() {
  return (
    <footer className="campaignCopyright">
      © {new Date().getFullYear()} hosting.com. All rights reserved.
    </footer>
  );
}

export function PhotoPicker({
  name,
  label,
  disabled,
  onPick,
}: {
  name?: string;
  label: string;
  disabled?: boolean;
  onPick?: (file?: File) => void;
}) {
  const [filename, setFilename] = useState('');
  return (
    <label className="photoPicker">
      <input
        type="file"
        name={name}
        required
        disabled={disabled}
        aria-label={label}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          setFilename(file?.name ?? '');
          onPick?.(file);
        }}
      />
      <UploadCloud size={23} />
      <span>
        <strong>{filename || label}</strong>
        <small>{filename ? 'Select another image' : 'JPEG, PNG or WebP up to 10 MB'}</small>
      </span>
      <b>Browse</b>
    </label>
  );
}
