import { KNOWN_VERSION_TAGS, creditNote, versionLabel, type Credit } from '@dsmn/shared';

interface Props {
  versionTags?: string[];
  credits?: Credit[];
  /** "Oficial" en la vista previa de descarga. */
  official?: boolean;
}

/** Marcas de versión ("Remix", "Cover"…) y de quién es ("cover de Soda Stereo"), junto al título. */
export function VersionBadges({ versionTags = [], credits = [], official = false }: Props) {
  const tags = versionTags.filter((t) => KNOWN_VERSION_TAGS.includes(t));
  const note = creditNote(credits);
  if (!official && tags.length === 0 && !note) return null;
  return (
    <span className="version-badges">
      {official && <span className="badge ok">Oficial</span>}
      {tags.map((t) => (
        <span key={t} className="badge">
          {versionLabel(t)}
        </span>
      ))}
      {note && <span className="credit-note">{note}</span>}
    </span>
  );
}
