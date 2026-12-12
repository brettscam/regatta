import './admin.css';
import { openAdmin } from './ui/admin';

// The owner's dashboard: a page of its own on the website (/admin, or ?admin=1 on the game), with none of the game in it.
void openAdmin(document.getElementById('admin') as HTMLElement);
