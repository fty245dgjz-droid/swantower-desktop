// Bu Mac'e özel sabit yollar. Uygulama paketlendiğinde (electron-builder),
// __dirname app.asar içine düşer ve artık swantower-web/swantower-api'nin
// gerçek konumuna karşılık gelmez — bu yüzden proje kökü mutlak olarak
// sabitleniyor. Taşınabilirlik (başka bir Mac'e kurulum) şimdilik hedef değil.
const PROJECT_ROOT = '/Users/rational/Documents/claud dosyasi';

module.exports = {
  WEB_DIST: `${PROJECT_ROOT}/swantower-web/dist`,
  API_DIR: `${PROJECT_ROOT}/swantower-api`,
};
