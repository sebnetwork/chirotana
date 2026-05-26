import { useEffect, useState } from 'react';
import { onValue, ref } from 'firebase/database';

import { rtdb } from '../config/firebase';

export type LibraryExercise = {
  id: string;
  titre: string;
  videoUrl: string;
  vignette?: string;
  duree_minutes?: number;
};

/**
 * Bibliothèque globale `chiro/exercices` (même source que l’admin).
 */
export function useExercisesCatalog(): {
  exercisesById: Record<string, LibraryExercise>;
  loading: boolean;
} {
  const [exercisesById, setExercisesById] = useState<Record<string, LibraryExercise>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const r = ref(rtdb, 'chiro/exercices');
    return onValue(
      r,
      (snap) => {
        const raw = snap.val() as Record<string, Record<string, unknown>> | null;
        const next: Record<string, LibraryExercise> = {};
        if (raw) {
          for (const [id, row] of Object.entries(raw)) {
            if (!row || typeof row !== 'object') continue;
            const titre = typeof row.titre === 'string' ? row.titre : '';
            const videoUrl = typeof row.videoUrl === 'string' ? row.videoUrl : '';
            if (!videoUrl.trim()) continue;
            next[id] = {
              id,
              titre: titre.trim(),
              videoUrl: videoUrl.trim(),
              vignette: typeof row.vignette === 'string' ? row.vignette.trim() : undefined,
              duree_minutes:
                typeof row.duree_minutes === 'number' && Number.isFinite(row.duree_minutes)
                  ? row.duree_minutes
                  : undefined,
            };
          }
        }
        setExercisesById(next);
        setLoading(false);
      },
      () => {
        setLoading(false);
      },
    );
  }, []);

  return { exercisesById, loading };
}
