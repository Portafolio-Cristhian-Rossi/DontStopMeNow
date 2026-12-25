import { useEffect, useState } from 'react';
import { EditTracksDialog } from './EditTracksDialog.tsx';
import { onEditTracksRequest } from './editTracks.ts';
import { notify } from './Toast.tsx';

/** Atiende los pedidos de `requestEditTracks`; el resultado se avisa con el Toast. */
export function EditTracksHost() {
  const [trackIds, setTrackIds] = useState<string[] | null>(null);

  useEffect(() => onEditTracksRequest(setTrackIds), []);

  if (!trackIds) return null;
  return (
    <EditTracksDialog
      trackIds={trackIds}
      onClose={(message) => {
        setTrackIds(null);
        if (message) notify(message);
      }}
    />
  );
}
