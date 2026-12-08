import React, { useEffect, useState } from 'react';
import type { ContentController, ContentUiSnapshot } from '../controller';
import { ComposeStatusPill } from './ComposeStatusPill';
import { ReadingCard } from './ReadingCard';

interface AppProps {
  controller: ContentController;
}

export const App: React.FC<AppProps> = ({ controller }) => {
  const [snapshot, setSnapshot] = useState<ContentUiSnapshot>(() => controller.getSnapshot());

  useEffect(() => {
    return controller.subscribe(setSnapshot);
  }, [controller]);

  return (
    <div className="sl-layer">
      <ReadingCard
        state={snapshot.reading}
        onExpandPill={controller.expandReadingPill}
        onClose={() => controller.hideReading(true)}
        onTogglePin={controller.toggleReadingPinned}
        onToggleOriginal={controller.toggleReadingShowOriginal}
        onChangeTargetLang={controller.setReadingTargetLang}
      />

      <ComposeStatusPill
        state={snapshot.pill}
        toggleHotkey={snapshot.settings.hotkeys.toggleCompose}
        onToggleView={controller.toggleComposeView}
        onRestoreDraft={controller.restoreAvailableDraft}
        onDismiss={controller.hidePill}
      />
    </div>
  );
};
