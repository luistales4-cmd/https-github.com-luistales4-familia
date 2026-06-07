const { app, BrowserWindow, nativeImage } = require('electron');
const path = require('path');

// Define a writable userData folder to avoid cache permission errors on Windows
const userDataPath = path.join(app.getPath('appData'), 'familia-electron');
app.setPath('userData', userDataPath);

// Disable GPU rendering (prevents GPU cache errors on restricted environments)
app.commandLine.appendSwitch('disable-gpu');

function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png');
  const appIcon = nativeImage.createFromPath(iconPath);

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    icon: appIcon,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  win.loadURL('https://familia-chi-lac.vercel.app/');
  win.removeMenu();
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
