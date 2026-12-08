import React from 'react';
import { MainPanel } from '@/ui/MainPanel';

export const App: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#f6f7f9] py-8 px-4">
      <MainPanel standalone />
    </div>
  );
};
