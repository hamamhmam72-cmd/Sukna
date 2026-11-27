import { createRoot } from 'react-dom/client';
import Showroom3D from '../src/components/showroom/Showroom3D';
import '../src/index.css';

createRoot(document.getElementById('root')!).render(
  <Showroom3D className="h-[600px] w-[900px]" />,
);
