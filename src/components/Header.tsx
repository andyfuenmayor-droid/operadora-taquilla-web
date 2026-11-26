import React from 'react';
import { TopBar } from './Layout/TopBar';

interface HeaderProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
}

export const Header: React.FC<HeaderProps> = ({ currentTab, onTabChange }) => {
  return <TopBar currentTab={currentTab} onTabChange={onTabChange} />;
};
