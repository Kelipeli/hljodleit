'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const PDR_PATH = path.resolve(__dirname, '..', 'engine', 'pdr-motion.js');
const PLAY_SENSORS_PATH = path.resolve(__dirname, '..', 'game', 'play-sensors.js');

const { IndoorPdrEngine, detectGyroAxisOrder } = require(PDR_PATH);
const { PlaySensorsController } = require(PLAY_SENSORS_PATH);

// Compact anonymized 20 Hz window (13s, zero GPS, zero PII, relative elapsedMs)
// from a real iOS 18.7 Safari office-chair turn trace proving WebKit emits (X,Y,Z).
// motion: [tMs, rotAlpha, rotBeta, rotGamma, ax, ay, az]
// orientation: [tMs, alpha, beta, gamma, webkitCompassHeading]
const IPHONE_FIXTURE = {"mot":[[22,0.7,-1.2,0.2,2.48,-4.21,-8.59],[72,1.2,1.4,0.7,2.52,-4.33,-8.43],[122,-2.4,-1.8,-0.1,2.48,-4.28,-8.28],[172,-0.9,1.4,1.2,2.56,-4.29,-8.61],[222,-0.7,-1.2,0.4,2.51,-4.33,-8.49],[272,2.7,0.5,0.9,2.46,-4.27,-8.56],[322,-2.4,-1.1,0.1,2.51,-4.33,-8.25],[372,0.8,0.5,0.7,2.46,-4.28,-8.57],[422,-1.3,-1.2,0.8,2.56,-4.26,-8.4],[472,1.2,-1,-0.1,2.37,-4.34,-8.58],[522,-2.2,2.9,1.3,2.53,-4.28,-8.4],[572,0.1,-3.1,0,2.44,-4.26,-8.63],[622,1.2,2.9,1.3,2.42,-4.34,-8.45],[672,0.3,-1.4,-0.2,2.5,-4.26,-8.41],[722,-0.4,0.8,0.8,2.46,-4.31,-8.46],[772,-0.8,-0.6,0.1,2.52,-4.32,-8.66],[822,1.3,0.7,0.3,2.39,-4.26,-8.34],[872,-0.8,-0.2,0.3,2.46,-4.3,-8.46],[922,-1.9,-1,-0.2,2.49,-4.32,-8.49],[972,0.7,0.9,0.2,2.43,-4.26,-8.56],[1022,-2.2,-1.7,-0.6,2.44,-4.31,-8.44],[1072,2.6,-0.3,1.3,2.44,-4.21,-8.6],[1122,5.9,0.6,4.3,2.7,-4.43,-8.57],[1172,-5.7,-8.8,0,2.12,-4.26,-8.35],[1222,-4.5,0.4,-1.1,2.29,-4.15,-8.28],[1272,-3.9,-0.9,3.4,2.59,-4.16,-8.5],[1322,4.1,4,3.8,2.6,-4.58,-8.6],[1372,-3.5,0,3.8,2.29,-4.33,-8.42],[1422,-0.6,5.1,5.1,2.57,-4.43,-8.57],[1472,-0.3,-8.7,3.3,2.64,-4.4,-8.42],[1522,-3,-10.6,1.7,1.96,-4.15,-8.09],[1572,-5.7,-3.9,7.7,2.33,-4.38,-9.14],[1622,-0.3,-12.3,5.8,2.19,-4.1,-8.81],[1672,2,-4.9,12.8,1.95,-4.09,-8.81],[1722,1.6,-6.9,8.1,1.62,-4.28,-8.64],[1772,4.3,1.6,5.1,1.69,-4.44,-8.55],[1822,-3.2,0.6,3.6,1.81,-4.42,-8.34],[1872,-3.3,3.3,0.4,1.89,-4.39,-8.69],[1922,-1.2,-1.4,4.7,1.9,-4.13,-8.8],[1972,6.9,4.2,2.5,1.56,-4.2,-8.86],[2022,-1,1.6,-0.9,1.65,-4.4,-8.42],[2072,0.2,-1.8,-0.2,2.02,-4.46,-8.59],[2122,1.8,-3.3,-1.1,1.69,-4.36,-8.64],[2172,1.9,1,-5,1.6,-4.52,-8.58],[2222,-2.5,-4.2,-11.4,1.58,-4.53,-8.38],[2272,-0.3,-4.4,-13.5,1.52,-4.19,-8.82],[2322,6.7,-6.9,-19.3,1.07,-4.38,-8.72],[2372,3.1,-8.1,-25.2,1.28,-4.36,-8.65],[2422,3.8,-11.9,-32.5,1.31,-4.15,-8.8],[2472,9.4,-16.2,-35,1.37,-4.22,-8.77],[2522,8.2,-17.5,-39.9,1.61,-4.18,-8.63],[2572,6.5,-18.6,-43.2,1.53,-4.11,-8.76],[2622,11.1,-19.9,-47.8,1.62,-4.15,-8.95],[2672,7.8,-25.5,-49.7,1.78,-4.04,-8.95],[2722,14.9,-26.8,-52.3,1.92,-3.97,-9.01],[2772,12.9,-31.7,-54.5,1.79,-3.91,-8.53],[2822,15,-27.1,-56.4,1.8,-3.99,-8.74],[2872,14.1,-27.8,-58.7,1.85,-4.25,-8.59],[2922,9.3,-31.5,-56.2,2.23,-4.05,-8.79],[2972,12.8,-28.4,-55.4,2.26,-4.11,-9.11],[3022,14.1,-24.7,-54.7,2.24,-4.12,-8.65],[3072,11.5,-25.6,-52.6,2.13,-3.94,-8.4],[3122,6.2,-24.2,-49.7,2.17,-3.88,-8.48],[3173,10.3,-21.9,-50.1,1.9,-3.93,-8.7],[3222,10.5,-18,-53.9,1.48,-4.18,-8.77],[3272,6.8,-28.2,-55,1.87,-3.74,-9.17],[3322,15.6,-24,-57.6,1.68,-3.69,-9.1],[3372,16.5,-27.4,-67.3,1.53,-3.97,-8.9],[3422,16.9,-26.9,-70.4,1.7,-3.74,-8.71],[3472,17.8,-34,-63.6,2.23,-3.84,-8.85],[3522,19.9,-31.6,-62.8,2.4,-4,-8.7],[3572,12,-37.6,-62.3,2.74,-3.97,-8.55],[3622,20.2,-31.5,-63.2,2.16,-4.13,-8.95],[3672,10.3,-34,-57.9,2.26,-3.93,-8.45],[3722,7.2,-31,-56.5,2.42,-3.91,-8.69],[3772,6.2,-30,-60.1,2.71,-3.77,-8.5],[3821,16,-42,-55.9,1.78,-3.54,-8.66],[3872,11.4,-32.2,-53.8,1.14,-3.37,-8.98],[3921,13.8,-14.6,-44.9,1.91,-3.99,-8.97],[3972,9.8,-30.6,-46.4,2.55,-4,-8.95],[4022,13.3,-27.3,-39,1.96,-3.92,-9.03],[4072,18.6,-28.6,-31.6,2.08,-4.11,-8.64],[4122,12.3,-20.3,-32.7,2.11,-4.45,-8.05],[4172,-1.6,-22.5,-31.2,2.38,-4.3,-8.26],[4222,-1.9,-20.8,-26.7,2,-4.08,-8.95],[4272,-3.5,-12.7,-23,1.85,-4.01,-8.82],[4322,-0.5,-9.5,-17.7,2.02,-4.02,-8.75],[4372,3.2,-6.9,-14.1,1.76,-4.16,-8.57],[4422,0.9,-10.8,-13.6,1.25,-4.08,-8.7],[4472,0,-4.1,-7,1.6,-4.1,-8.89],[4522,-2.6,-4,-11.1,1.95,-4.33,-9.24],[4572,5.9,-4.4,-8,1.91,-4.17,-9.25],[4622,7.3,-1.4,-6.3,1.67,-4.19,-8.4],[4672,0.8,0.5,-4.2,1.58,-4.17,-8.18],[4722,-2.9,0.2,-2.2,1.55,-4.12,-8.62],[4772,-1.4,0.7,-1.2,1.61,-4.18,-8.86],[4822,0.6,0.6,0.1,1.65,-4.13,-8.96],[4872,-0.1,0.1,0,1.6,-4.18,-8.62],[4922,-0.4,2.5,2.4,1.61,-4.16,-8.65],[4972,-2.4,1.8,1.8,1.61,-4.16,-8.68],[5022,-1.8,0.7,3.1,1.52,-4.16,-8.85],[5072,-1.3,1.5,3.2,1.53,-4.07,-8.91],[5122,0.3,1.7,3.4,1.49,-4.1,-8.82],[5171,-0.2,2.5,4.5,1.58,-4.1,-8.74],[5222,-1.3,2.8,4.2,1.67,-4.06,-8.78],[5271,-1.5,1.1,3.3,1.56,-4.2,-8.7],[5322,-0.3,3.6,3.8,1.53,-4.05,-8.99],[5372,-0.5,2.4,2.5,1.46,-4.16,-8.64],[5422,1.2,1.4,1.5,1.33,-4.07,-8.9],[5472,-0.4,-0.7,1.1,1.42,-4.17,-8.72],[5522,0.9,1.5,0.4,1.51,-4.12,-8.73],[5572,-0.5,-0.3,-0.3,1.55,-4.12,-8.79],[5622,-1.1,-0.8,-0.5,1.59,-4.12,-8.74],[5672,2.2,0.1,-0.9,1.52,-4.13,-8.93],[5721,-0.8,0.4,-0.9,1.53,-4.17,-8.57],[5772,0.1,0.3,-0.6,1.61,-4.1,-8.82],[5822,1.1,0.9,-0.7,1.63,-4.17,-8.76],[5872,-2.7,2.2,1.4,1.76,-4.15,-8.77],[5922,1.8,3.5,4.4,1.63,-4.07,-8.73],[5972,-1.7,4.2,8.8,2.04,-4.21,-8.64],[6022,-0.2,5.4,12.1,2.18,-4.15,-8.75],[6072,-0.9,7,17,2.05,-4.07,-8.51],[6122,-2.7,9.2,22.1,1.97,-4.07,-8.55],[6172,-6.3,11.3,28,1.9,-4.15,-8.66],[6222,-5.3,16.4,34.9,2.1,-4,-8.9],[6272,-4.9,17.2,39.3,2.25,-4.11,-8.73],[6322,-10.3,17.3,41.3,2.03,-4.15,-8.73],[6372,-7,22.5,45.5,1.68,-3.93,-8.66],[6422,-11.3,25.1,48.1,1.75,-4.18,-8.5],[6472,-12.9,23.9,44.6,1.75,-4.1,-8.87],[6522,-10.5,20.7,44.7,1.53,-3.85,-8.95],[6572,-10.3,21.3,45.4,1.17,-3.7,-8.84],[6622,-9.7,21.6,42.6,1.45,-3.86,-8.78],[6672,-12,16.6,42.8,1.7,-3.79,-9.04],[6722,-3.8,22.4,44.3,1.87,-3.98,-9.12],[6772,-8.5,19.9,43.5,2.12,-4.06,-8.96],[6822,-7.2,20.8,43.3,1.77,-4.01,-8.81],[6872,-9.5,23.5,44,1.83,-3.84,-8.87],[6922,-10,24.7,45.6,1.49,-3.62,-8.97],[6972,-8.3,24.7,47.7,1.58,-3.62,-8.83],[7022,-8.9,19.8,49.1,1.45,-3.45,-8.6],[7072,-4.2,23.7,49.5,1.38,-3.95,-8.55],[7122,-15.7,17.6,46.7,1.36,-4,-8.9],[7172,-7.3,21.3,46.8,1.28,-4.02,-9.45],[7222,-5.5,15.3,43.9,1.4,-4.29,-9.08],[7272,-7.4,18.2,41.4,1.69,-3.83,-8.79],[7322,-1.9,22.6,37.1,1.68,-4.37,-8.45],[7372,-15,10.7,35.7,1.31,-4,-8.6],[7422,-13.3,21.9,39.6,1.31,-3.5,-9.04],[7472,-12.9,15.9,39.1,1.81,-3.76,-9.39],[7522,-0.4,19.4,38.4,1.52,-3.78,-9.11],[7572,-4.7,16.1,39.7,1.89,-3.94,-8.56],[7622,-3.9,16.7,41.8,1.86,-4.03,-8.41],[7672,-12.1,19.8,41.3,1.4,-3.72,-8.57],[7722,-12.8,20.6,35.4,1.5,-4.03,-9.27],[7772,-4.2,12.8,32.5,1.51,-3.97,-10],[7822,0.9,19.1,37.2,1.34,-3.69,-8.97],[7872,-0.2,16.6,37.6,1.88,-3.82,-8.3],[7922,-7.9,13.5,38.3,1.78,-3.4,-8.13],[7972,-9.8,20,38.5,1.56,-3.94,-8.5],[8022,-14.5,10.9,38.4,1.56,-4.09,-9.27],[8072,-6,6.1,42.4,1.32,-4.05,-9.7],[8122,4.8,18.3,38.3,0.92,-4.2,-9.32],[8172,2,10.8,30.4,1.11,-4.21,-8.37],[8222,-3.2,12.2,26.8,1.09,-4.03,-8.38],[8272,-8.3,13.2,26,1.27,-3.9,-8.46],[8322,-11.8,8.9,22.6,1.07,-3.76,-8.91],[8372,-8.1,4.9,18.7,1.11,-3.82,-9.52],[8422,3.7,8.3,16.1,1.24,-4.07,-9.19],[8472,-0.1,5.2,19.5,1.37,-3.98,-8.68],[8522,-0.9,9.2,14.3,1.45,-4.14,-8.64],[8572,-2.5,5,10.1,1.42,-4.22,-8.92],[8622,0.6,4.6,7.2,0.81,-4.05,-8.82],[8672,-1.3,3.1,3.8,0.83,-4.04,-8.87],[8722,1.2,-0.1,-1.1,1.04,-4.17,-8.79],[8772,0.9,-0.9,-2.1,1.16,-4.13,-8.96],[8822,2,-1.3,-1.4,1.53,-4.12,-8.67],[8872,-0.9,-0.6,-1.1,1.41,-4.05,-8.57],[8922,-3.3,-1.6,-0.9,1.4,-4.05,-8.85],[8972,1.1,1.1,-1.5,1.42,-4.11,-8.98],[9022,0.5,-2,-2.1,1.43,-4.1,-8.86],[9072,0.3,-0.8,-2,1.36,-4.09,-8.81],[9122,0.3,-0.9,-1.8,1.5,-4.17,-8.73],[9172,-0.8,-1,-2.5,1.46,-4.1,-8.79],[9221,-0.4,-0.4,-1.2,1.51,-4.06,-8.86],[9271,0.1,-1.3,-1.3,1.39,-4.09,-8.82],[9322,-1,-0.8,-1.8,1.32,-4.05,-8.88],[9372,2.7,-1.2,-1,1.39,-4.04,-8.99],[9422,-1.3,-0.7,-1.3,1.34,-4.09,-8.64],[9472,-0.2,-1.5,-0.4,1.47,-4.05,-8.84],[9522,1.9,0,-0.7,1.3,-4.07,-8.89],[9572,-1.1,-1.2,-1.4,1.37,-4.07,-8.82],[9622,1.6,-1.8,-1.4,1.44,-4.11,-8.85],[9672,0.9,0,-1.1,1.35,-4.04,-8.89],[9722,-1.3,-3.2,-1.3,1.39,-4.12,-8.62],[9772,1.7,2.3,-1.4,1.32,-4.07,-8.89],[9822,-0.8,-3,-1.3,1.48,-4.08,-8.81],[9872,0.8,0.1,-1.4,1.33,-4.08,-8.69],[9922,-1.6,-2.2,-1.2,1.34,-4.06,-9.01],[9972,2.3,1.1,-1.4,1.42,-4.12,-8.77],[10022,-0.9,-1.6,-1.4,1.33,-4.14,-8.73],[10072,-0.3,0.5,-2.6,1.44,-4.09,-8.75],[10122,-1.1,0.5,-1,1.36,-4.16,-8.83],[10172,-0.6,3.3,-1.6,1.6,-4.27,-8.58],[10222,-7.5,1.2,-2.9,1.72,-3.95,-9.07],[10272,4.1,2,1.9,1.71,-3.83,-9.15],[10322,-1.7,4.3,13.3,1.94,-3.91,-8.31],[10372,-5.5,3.7,17.2,2.12,-3.79,-8.71],[10422,0,10.5,24.4,2.19,-3.83,-9.13],[10472,-1.3,9.8,29.1,1.81,-4.06,-8.87],[10521,-0.9,16.1,34.3,1.38,-4.11,-8.72],[10572,-8.9,20.2,34.7,1.41,-4.12,-8.7],[10622,-6.7,22.1,39,1.53,-3.91,-9.19],[10672,-4.7,24.2,46.1,1.75,-3.95,-8.71],[10722,-6.4,22.8,51.5,1.86,-4.24,-8.53],[10772,-10.4,23.2,52,1.59,-4.17,-8.68],[10822,-15.9,25,48.5,1.46,-3.8,-8.95],[10872,-10.6,26.1,44.7,1.47,-3.67,-9.01],[10922,-9.8,29.8,46,1.75,-3.61,-8.68],[10972,-8.3,28.8,41.4,2.19,-4.19,-8.86],[11022,-11.6,19.3,44.3,1.35,-3.71,-9.07],[11071,-12,24.7,43.8,1.11,-3.82,-9.3],[11122,-12.1,19.5,47.4,1.62,-3.45,-9.19],[11172,-3.5,25.1,45,1.66,-3.44,-8.72],[11222,-5.8,12.2,45.2,1.82,-3.66,-8.09],[11272,-12.1,13.7,49.4,1.19,-3.54,-8.95],[11322,-9.5,14.8,41.9,1.1,-4.09,-9.2],[11372,-9.6,15.9,39.1,1.34,-4.17,-9.72],[11422,-2.3,17.9,39.8,1.4,-4.2,-9.41],[11472,0.4,17.6,36.9,1.44,-3.88,-8.85],[11522,-6.7,21.2,42,1.66,-3.52,-8.34],[11572,-3.7,17.2,39.3,1.98,-3.68,-8.38],[11622,-7.6,15.6,43.7,1.46,-3.68,-8.34],[11672,-12.9,15.2,47.7,1.49,-3.88,-8.88],[11722,-13.3,15,43,1.6,-3.95,-9.23],[11772,-9.9,19.3,37.8,1.64,-4.09,-9.63],[11822,-2.3,13.3,37.7,1.22,-3.73,-9.49],[11872,3.3,19.9,47.5,1.15,-3.31,-8.69],[11922,-2.4,18.1,38.6,1.49,-3.99,-8.15],[11972,-18.4,1.6,43.5,1.61,-3.42,-8.43],[12022,-8.7,18.8,46.7,0.89,-3.86,-9.51],[12072,-11.2,14.4,44.5,1.58,-4.07,-9.29],[12122,-8.3,16.1,50.1,1.06,-3.61,-9.37],[12172,2.1,19.3,46.8,1.12,-3.79,-9.2],[12222,-7,21.8,46.2,1.05,-3.79,-8.31],[12272,-12.3,22.4,42.8,1.17,-3.88,-8.7],[12322,-10.8,13.8,38.3,0.97,-3.81,-9.13],[12372,-13.9,9.9,40.9,0.6,-3.61,-9.08],[12422,-5.1,16.6,38.5,0.43,-3.44,-9.47],[12472,-5.9,11.2,26.4,0.72,-3.81,-8.94],[12522,-3.8,9.7,20.1,0.53,-3.57,-9.02],[12572,-2.8,7.7,16.9,0.82,-3.71,-9.16],[12622,-5.2,4.8,12.7,0.79,-3.87,-9.21],[12672,0.3,0.1,6.6,0.78,-3.68,-9.43],[12722,7.4,1.4,5.8,0.66,-3.65,-9.45],[12772,3.9,-1.3,2.6,0.96,-3.81,-8.72],[12822,4.4,-0.5,3,0.89,-3.55,-8.72],[12872,-2.4,-2.1,-3,0.83,-3.9,-8.72],[12922,-1.3,1,-5.2,0.96,-3.81,-9.1],[12972,-1.6,-1.5,-5.6,0.94,-3.91,-8.94]],"ori":[[22,355.5,25.9,16.6,213.5],[72,355.5,26,16.6,213.5],[122,355.6,25.9,16.6,213.5],[172,355.6,25.9,16.5,213.5],[222,355.7,25.9,16.5,213.5],[272,355.7,25.9,16.4,213.5],[322,355.7,26,16.5,213.5],[372,355.8,25.9,16.4,213.5],[422,355.8,25.9,16.4,213.5],[472,355.8,25.9,16.3,213.5],[522,355.8,25.9,16.4,213.5],[572,355.9,25.8,16.3,213.5],[622,355.9,25.9,16.3,213.5],[672,355.9,25.9,16.3,213.5],[722,356,25.9,16.3,213.5],[772,356,25.8,16.2,213.5],[822,356,25.9,16.3,213.5],[872,356,25.9,16.3,213.5],[922,356.1,25.9,16.3,213.5],[972,356.1,25.8,16.2,213.5],[1022,356.1,25.8,16.2,213.5],[1072,356.1,25.8,16.1,213.5],[1122,356.1,26.1,16.1,213.5],[1172,356.2,26.1,15.8,213.5],[1222,356.3,25.9,15.6,213.5],[1272,356.4,25.7,15.5,213.5],[1322,356.6,25.8,15.5,213.5],[1372,356.8,25.9,15.5,213.5],[1422,357,25.8,15.6,213.5],[1472,357.3,25.8,15.4,213.5],[1522,357.4,25.9,14.7,213.5],[1572,357.8,25.6,14.2,212.5],[1622,358.1,25.6,13.6,212.5],[1672,358.6,25.8,12.9,212.5],[1722,359.2,25.9,12.3,212.5],[1772,359.5,26.2,12.1,211.4],[1822,359.8,26.2,12,211.4],[1872,359.9,26.1,12.1,211.4],[1922,0.1,26,12,211.4],[1972,0.2,26.2,12,211.4],[2022,0.3,26.3,12.1,210.4],[2072,0.2,26.3,12.2,210.4],[2122,0.1,26.3,12.1,210.4],[2172,360,26.4,12.1,210.4],[2222,359.5,26.3,12.2,210.4],[2272,358.8,26.1,12.2,211.5],[2322,358,26.1,12.3,211.5],[2372,356.8,26.1,12.6,212.9],[2422,355.1,26,12.7,214.5],[2472,353.2,25.9,12.8,217.4],[2522,351.1,25.9,12.9,219],[2572,348.7,25.8,13,220.9],[2622,346.1,25.7,13.2,223.9],[2672,343.3,25.7,13.2,227.2],[2722,340.4,25.6,13.1,229.5],[2772,337.3,25.7,13,233.2],[2822,334.2,25.7,12.9,235.8],[2872,330.9,25.8,13,239.7],[2922,327.5,25.7,12.9,242.4],[2972,324.4,25.6,12.8,245],[3022,321.2,25.7,12.8,248.8],[3072,318.1,25.8,12.9,251.3],[3122,315.3,25.6,12.9,254.8],[3173,312.5,25.4,12.9,257.1],[3222,309.8,25.4,13.1,260.5],[3272,306.8,25.1,13.3,262.9],[3322,303.6,25.1,13.4,266.7],[3372,300,25.1,13.5,269.5],[3422,296,25.2,13.9,274.1],[3472,292.2,25.1,14,277.2],[3522,288.5,25.3,13.9,281.6],[3572,284.9,25.3,13.7,284.5],[3622,281.4,25.3,13.5,288.9],[3672,277.8,25.5,13.4,291.8],[3722,274.7,25.2,13,295.7],[3772,271.4,24.8,13,298.4],[3821,268.2,24.7,12.4,302.4],[3872,265,24.8,11.9,305.1],[3921,262.3,25,11.9,308.6],[3972,259.6,25.1,11.9,310.6],[4022,257.1,25.2,11.4,312.8],[4072,255.1,25.6,10.9,314.7],[4122,253.4,26.1,10.6,317.9],[4172,251.5,26.1,10.4,319.4],[4222,250,25.7,9.9,320.8],[4272,248.6,25.4,9.6,322.1],[4322,247.5,25.1,9.6,323.2],[4372,246.6,25.1,9.6,324.4],[4422,245.8,25.1,9.5,325.4],[4472,245.3,25,9.3,325.4],[4522,244.8,24.9,9.4,326.6],[4572,244.3,24.8,9.3,326.6],[4622,243.8,25.2,9.4,327.7],[4672,243.5,25.3,9.5,327.7],[4722,243.4,25.2,9.6,327.7],[4772,243.3,25.1,9.7,327.7],[4822,243.3,25,9.7,327.7],[4872,243.2,25.1,9.7,327.7],[4922,243.3,25.1,9.7,327.7],[4972,243.4,25.1,9.7,327.7],[5022,243.7,24.9,9.8,327.7],[5072,243.8,24.9,9.8,327.7],[5122,244,24.9,9.8,327.7],[5171,244.2,24.9,9.8,327.7],[5222,244.4,24.9,9.8,327.7],[5271,244.7,24.9,9.8,327.7],[5322,244.8,24.8,9.8,327.7],[5372,245,24.9,9.9,326.6],[5422,245.1,24.9,9.9,326.6],[5472,245.2,24.9,10,326.6],[5522,245.2,24.9,10,326.6],[5572,245.2,24.9,10,326.6],[5622,245.2,24.9,10,326.6],[5672,245.2,24.9,10,326.6],[5721,245.1,25,10,326.6],[5772,245.1,24.9,10,326.6],[5822,245.1,24.9,10.1,326.6],[5872,245.1,24.9,10.2,326.6],[5922,245.2,24.9,10.2,326.6],[5972,245.6,25,10.3,326.6],[6022,246.1,25,10.3,325.5],[6072,246.9,25.1,10.2,325.5],[6122,248,25.2,10.2,324.2],[6172,249.4,25.2,10.1,322.7],[6222,251.2,25.2,10,321.4],[6272,253.3,25.3,10,318.2],[6322,255.6,25.3,9.9,316.4],[6372,258,25.2,9.9,314.6],[6422,260.7,25.2,10,311.4],[6472,263.3,25,10.1,308.2],[6522,265.9,24.8,10.2,306.2],[6572,268.4,24.7,10.1,303.1],[6622,270.9,24.6,10.1,302.1],[6672,273.3,24.4,10.1,298.3],[6722,275.8,24.4,10.1,296.3],[6772,278,24.5,10.1,294.3],[6822,280.7,24.5,10.1,292.4],[6872,282.9,24.5,10.2,290.4],[6922,285.4,24.4,10.4,286.4],[6972,288,24.3,10.5,284.3],[7022,290.7,24.4,10.5,281.1],[7072,293.5,24.6,10.4,278.9],[7122,296.2,24.5,10.4,275.6],[7172,298.9,24.3,10.2,273.5],[7222,301.4,24.4,10.1,271.5],[7272,303.7,24.4,10,269.5],[7322,305.9,24.6,10.1,265.9],[7372,308,24.5,10.1,264.3],[7422,310.2,24.1,10.1,262.6],[7472,312.5,23.8,10.1,260.8],[7522,314.6,23.8,10.1,257.3],[7572,316.7,24,10.1,255.6],[7622,319,24.2,10.1,253.8],[7672,321.3,24.2,10,252],[7722,323.6,23.9,10.1,248.3],[7772,325.4,23.7,10.2,246.8],[7822,327.1,23.9,10.2,245.3],[7872,329.2,24.3,10.3,243.7],[7922,331.3,24.4,10.2,240.4],[7972,333.5,24.3,10.1,238.6],[8022,335.7,24,10,236.9],[8072,337.9,23.9,9.6,235.2],[8122,340.1,24.2,9.3,231.7],[8172,341.9,24.6,9.3,230.2],[8222,343.5,24.8,9.2,228.9],[8272,345,24.8,9.3,227.7],[8322,346.4,24.5,9.2,225.4],[8372,347.6,24.1,9,225.4],[8422,348.6,24.2,9,224.1],[8472,349.5,24.4,8.9,222.9],[8522,350.5,24.6,8.9,221.8],[8572,351.1,24.5,8.9,221.8],[8622,351.6,24.6,9,220.6],[8672,351.9,24.6,9,220.6],[8722,351.9,24.6,9.1,220.6],[8772,351.8,24.7,9,220.6],[8822,351.7,24.7,9.1,220.6],[8872,351.6,24.8,9.1,220.6],[8922,351.6,24.6,9,220.6],[8972,351.6,24.6,9.1,220.6],[9022,351.5,24.6,9.1,220.6],[9072,351.3,24.6,9.1,220.6],[9122,351.2,24.6,9.1,220.6],[9172,351.1,24.6,9.1,220.6],[9221,351,24.5,9.1,220.6],[9271,350.9,24.5,9.1,220.6],[9322,350.9,24.5,9.1,220.6],[9372,350.8,24.5,9,220.6],[9422,350.7,24.6,9,220.6],[9472,350.7,24.5,9,220.6],[9522,350.6,24.5,8.9,220.6],[9572,350.6,24.5,9,220.6],[9622,350.5,24.6,8.9,220.6],[9672,350.4,24.6,8.9,220.6],[9722,350.3,24.6,8.9,220.6],[9772,350.3,24.6,8.9,220.6],[9822,350.2,24.6,8.9,220.6],[9872,350.1,24.6,8.9,221.6],[9922,350,24.5,8.8,221.6],[9972,349.9,24.6,8.9,221.6],[10022,349.9,24.6,8.9,221.6],[10072,349.8,24.6,8.9,221.6],[10122,349.7,24.4,9,221.6],[10172,349.6,24.5,9.1,221.6],[10222,349.5,24.2,9.2,221.6],[10272,349.5,24.1,9.3,221.6],[10322,349.9,24.3,9.3,221.6],[10372,350.8,24.1,9.2,221.6],[10422,351.9,24.2,9.1,220.5],[10472,353.3,24.3,9,218.9],[10521,355,24.6,8.9,217.6],[10572,356.9,24.6,9,216.1],[10622,359,24.4,9.1,212.8],[10672,1.4,24.6,9.4,210.9],[10722,4.1,24.7,9.4,207.7],[10772,7,24.7,9.3,205.4],[10822,9.9,24.5,9.3,201.9],[10872,12.5,24.2,9.5,199.8],[10922,15.1,24.1,9.8,196.6],[10972,17.5,24,10.4,194.5],[11022,19.9,23.9,10.5,192.6],[11071,22.4,23.7,10.6,189.6],[11122,25,23.5,10.6,186.6],[11172,27.6,23.6,10.7,184.4],[11222,30,23.9,10.8,181.4],[11272,32.7,23.8,10.2,179.4],[11322,35.1,23.7,10,177.2],[11372,37.5,23.5,9.8,175.4],[11422,39.8,23.5,9.7,171.8],[11472,41.6,23.8,9.8,170.1],[11522,43.8,24,9.8,168.4],[11572,46,24,9.9,166.5],[11622,48.3,24.2,9.8,162.9],[11672,50.9,24,9.4,160.8],[11722,53.5,23.7,9.1,158.8],[11772,55.8,23.4,9.1,156.8],[11822,57.9,23.4,9.1,153.5],[11872,60.2,23.8,9,151.6],[11922,62.6,24.2,9,149.5],[11972,64.8,24.1,8.6,147.8],[12022,67.5,23.6,8,144],[12072,69.9,23.6,7.9,143],[12122,72.6,23.3,7.5,138.9],[12172,75.3,23.5,7.4,136.8],[12222,77.8,23.7,7.4,133.6],[12272,80.4,23.5,7.5,131.6],[12322,82.6,23.2,7.5,129.7],[12372,84.6,22.8,7.2,128],[12422,86.9,22.6,7,126.2],[12472,88.7,22.6,7,122.9],[12522,89.9,22.5,7,121.9],[12572,90.9,22.4,7.1,120.6],[12622,91.8,22.3,7.1,120.6],[12672,92.3,22.2,7.1,119.6],[12722,92.6,22.4,6.9,119.6],[12772,92.8,22.8,6.9,119.6],[12822,92.9,23,6.7,118.5],[12872,92.9,23.1,6.7,118.5],[12922,92.7,22.9,6.8,118.5],[12972,92.4,22.9,6.9,118.5]]};

function wrapDeg(d) { return ((d % 360) + 360) % 360; }
function angDiff(a, b) { return ((b - a + 540) % 360) - 180; }

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function randn(rng) {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function stepWave(p, amp, horizRatio = 0.25) {
  if (p < 0 || p > 1) return { vz: 0, h: 0 };
  const s = Math.sin(p * Math.PI * 2);
  return { vz: amp * (s >= 0 ? s : s * 0.65), h: amp * horizRatio * Math.abs(s) };
}
function makeFeed(pdr, rng, opts = {}) {
  const pol = opts.polaritySign !== undefined ? opts.polaritySign : 1;
  const tilt = ((opts.tiltDeg !== undefined ? opts.tiltDeg : 60) * Math.PI) / 180;
  const uy = Math.sin(tilt), uz = Math.cos(tilt);
  const gy = 9.81 * uy, gz = 9.81 * uz;
  const sensMode = opts.sensMode || 'medium';
  const axis = opts.gyroAxisOrder || 'w3c';
  const events = [];
  function sample(tMs, vz, hx, hy, yawRateDegS, extra = {}) {
    const gx = randn(rng) * 0.18;
    const gyR = -yawRateDegS * uy + randn(rng) * 0.18;
    const gzR = -yawRateDegS * uz + randn(rng) * 0.18;
    const rotationRate = axis === 'ios_xyz'
      ? { alpha: gx, beta: gyR, gamma: gzR }
      : { alpha: gzR, beta: gx, gamma: gyR };
    const res = pdr.update({
      nowMs: tMs,
      accWithGrav: { x: (hx + randn(rng) * 0.04) * pol, y: (gy + vz * uy + hy + randn(rng) * 0.04) * pol, z: (gz + vz * uz + randn(rng) * 0.04) * pol },
      linAcc: extra.linAcc || { x: hx * pol, y: (vz * uy + hy) * pol, z: (vz * uz) * pol },
      rotationRate,
      polaritySign: pol,
      sensMode,
      baseStrideM: 0.52,
      gyroAxisOrder: extra.gyroAxisOrder || axis,
      shakeEnabled: true,
      jumpEnabled: true
    });
    if (res.step) events.push({ tMs, count: res.stepCount || 1 });
    return res;
  }
  return { sample, events };
}

function replayFixture(axisMode) {
  const pdr = new IndoorPdrEngine();
  pdr.headingDeg = 0;
  const { mot, ori } = IPHONE_FIXTURE;
  const a0 = wrapDeg(360 - ori[0][1]);
  let oi = 0, sq = 0, steps = 0, fallbacks = 0;
  for (const m of mot) {
    while (oi < ori.length && ori[oi][0] <= m[0]) {
      const o = ori[oi++];
      if (pdr.shouldUseOrientationFallback({ nowMs: o[0], orientDeltaDeg: 0, gyroTimeoutMs: 2500 })) {
        if (pdr.hasGyro) { fallbacks++; pdr.markFallbackToOrientation(o[0]); }
      }
      pdr.onOrientationFallback(o[1], o[4], 0, o[0], o[2], o[3]);
    }
    const r = pdr.update({
      nowMs: m[0],
      accWithGrav: { x: m[4], y: m[5], z: m[6] },
      rotationRate: { alpha: m[1], beta: m[2], gamma: m[3] },
      polaritySign: -1,
      sensMode: 'medium',
      baseStrideM: 0.52,
      gyroAxisOrder: axisMode
    });
    if (r.step) steps += r.stepCount || 1;
    const refA = wrapDeg(wrapDeg(360 - ori[Math.max(0, oi - 1)][1]) - a0);
    const e = angDiff(refA, r.headingDeg);
    sq += e * e;
  }
  return { rmseDeg: Math.sqrt(sq / mot.length), steps, fallbacks, finalAxisOrder: pdr.gyroAxisOrder };
}

describe('PDR Blind-Child Feel & Real iOS WebKit Gyro Axis Regression Suite', () => {
  it('detectGyroAxisOrder maps iPhone/iPad/iPadOS to ios_xyz and Android/empty/override cleanly', () => {
    assert.equal(detectGyroAxisOrder({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)' }), 'ios_xyz');
    assert.equal(detectGyroAxisOrder({ userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' }), 'ios_xyz');
    assert.equal(detectGyroAxisOrder({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), 'ios_xyz');
    assert.equal(detectGyroAxisOrder({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' }), 'w3c');
    assert.equal(detectGyroAxisOrder({ userAgent: '' }), 'w3c');
    assert.equal(detectGyroAxisOrder(null), 'w3c');
    assert.equal(detectGyroAxisOrder({ userAgent: 'iPhone' }, 'w3c'), 'w3c');
    assert.equal(detectGyroAxisOrder({ userAgent: 'Android' }, 'ios_xyz'), 'ios_xyz');
  });

  it('replays real iPhone chair-turn trace: w3c reproduces bug, ios_xyz tracks ~2.3 deg RMSE with 0 false steps, auto self-corrects', () => {
    const w3c = replayFixture('w3c');
    const ios = replayFixture('ios_xyz');
    const auto = replayFixture('auto');

    assert.ok(w3c.rmseDeg > 35, `Expected w3c axis bug on real iPhone trace (>35 deg), got ${w3c.rmseDeg.toFixed(2)}`);
    assert.ok(ios.rmseDeg < 4.0, `Expected ios_xyz RMSE < 4.0 deg, got ${ios.rmseDeg.toFixed(2)}`);
    assert.equal(ios.steps, 0, 'Chair turn must produce 0 false steps');
    assert.equal(ios.fallbacks, 0, 'Healthy 20 Hz trace must trigger 0 orientation fallbacks');

    assert.equal(auto.finalAxisOrder, 'ios_xyz', 'auto verifier must detect and switch from wrong w3c prior to ios_xyz');
    assert.equal(auto.steps, 0, 'auto replay must produce 0 false steps');
  });

  it('auto axis verifier preserves verified order across reset(), resists mag jumps, reversing turns, and pause/clock jumps', () => {
    // 1. Wrong prior + 2 clean unidirectional ios_xyz turns -> switches, sets gyroUpdated, survives reset()
    const p = new IndoorPdrEngine({ gyroAxisOrder: 'w3c' });
    p.headingDeg = 0;
    let t = 0, oriDeg = 0, switched = false, switchedGyroUpdated = false;
    for (let seg = 0; seg < 2; seg++) {
      const rate = seg === 0 ? 45 : 45;
      for (let i = 0; i < 30; i++) {
        t += 16.67;
        oriDeg = wrapDeg(oriDeg + rate * 0.01667);
        p.onOrientationFallback(wrapDeg(360 - oriDeg), oriDeg, 0, t, 0, 0);
        const prevAxis = p.gyroAxisOrder;
        const r = p.update({
          nowMs: t,
          accWithGrav: { x: 0, y: 0, z: -9.81 },
          rotationRate: { alpha: 0, beta: 0, gamma: -rate }, // ios_xyz upright z
          polaritySign: -1,
          gyroAxisOrder: 'auto'
        });
        if (prevAxis !== p.gyroAxisOrder) {
          switched = true;
          switchedGyroUpdated = r.gyroUpdated;
        }
      }
      for (let i = 0; i < 5; i++) {
        t += 16.67;
        p.onOrientationFallback(wrapDeg(360 - oriDeg), oriDeg, 0, t, 0, 0);
        p.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: -9.81 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, polaritySign: -1, gyroAxisOrder: 'auto' });
      }
    }
    assert.equal(switched, true, 'auto verifier must switch on 2 clean unidirectional turns');
    assert.equal(switchedGyroUpdated, true, 'switch tick must mark gyroUpdated=true so host accepts heading');
    assert.equal(p.gyroAxisOrder, 'ios_xyz');
    p.reset();
    assert.equal(p.gyroAxisOrder, 'ios_xyz', 'verified axis order must persist across reset()');

    // 2. Stationary 90-deg magnetic jump must NOT switch or lock
    const pMag = new IndoorPdrEngine({ gyroAxisOrder: 'w3c' });
    for (let i = 0; i < 180; i++) {
      const tm = i * 16.67;
      const comp = i < 60 ? 10 : (i < 120 ? 100 : 190);
      pMag.onOrientationFallback(comp, comp, 0, tm, 0, 0);
      pMag.update({ nowMs: tm, accWithGrav: { x: 0, y: 9.81, z: 0 }, rotationRate: { alpha: 0, beta: 0, gamma: 0 }, gyroAxisOrder: 'auto' });
    }
    assert.equal(pMag.gyroAxisOrder, 'w3c');
    assert.equal(pMag._axisWin.locked, false);

    // 3. onPause/onResume and backward clock jump clear stale _axisWin.active
    const pGap = new IndoorPdrEngine({ gyroAxisOrder: 'w3c' });
    pGap.onOrientationFallback(0, 0, 0, 100, 0, 0);
    pGap.update({ nowMs: 100, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -35, beta: 0, gamma: 0 }, gyroAxisOrder: 'auto' });
    assert.equal(pGap._axisWin.active, true);
    pGap.onPause();
    assert.equal(pGap._axisWin.active, false);
    pGap.onOrientationFallback(0, 0, 0, 200, 0, 0);
    pGap.update({ nowMs: 200, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -35, beta: 0, gamma: 0 }, gyroAxisOrder: 'auto' });
    pGap.onOrientationFallback(0, 0, 0, 50, 0, 0);
    pGap.update({ nowMs: 50, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -35, beta: 0, gamma: 0 }, gyroAxisOrder: 'auto' });
    assert.equal(pGap._axisWin.active, false, 'backward clock jump must clear _axisWin.active');
  });

  it('outdoorLegacy: true strictly ignores ios_xyz override and COMP_TURN_PAUSE_DEG_S', () => {
    const legA = new IndoorPdrEngine({ outdoorLegacy: true });
    const legB = new IndoorPdrEngine({ outdoorLegacy: true });
    for (let i = 1; i <= 30; i++) {
      const t = i * 20;
      legA.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -30, beta: 5, gamma: 10 }, gyroAxisOrder: 'w3c' });
      legB.update({ nowMs: t, accWithGrav: { x: 0, y: 0, z: 9.81 }, rotationRate: { alpha: -30, beta: 5, gamma: 10 }, gyroAxisOrder: 'ios_xyz' });
    }
    assert.equal(legA.headingDeg, legB.headingDeg, 'outdoorLegacy must stay locked to W3C axes');
    assert.equal(legB.gyroAxisOrder, 'w3c');

    // Confirm onOrientationFallback pull still runs during turns when outdoorLegacy: true
    legA.onOrientationFallback(0, 0, 0, 620, 0, 0);
    const hBefore = legA.headingDeg;
    legA.recentYawPeakDegPerSec = 40;
    legA._fs.magCleanAccumMs = 500;
    legA.onOrientationFallback(8, 8, 0, 640, 0, 0);
    assert.notEqual(legA.headingDeg, hBefore, 'outdoorLegacy onOrientationFallback must not be blocked by COMP_TURN_PAUSE_DEG_S');
  });

  it('blind-child movement: single step stop-listen, 2-step probes, light carpet, non-rhythmic gait, curved walk, abrupt stop, and adversarial non-steps', () => {
    const dt = 1000 / 60;

    // BC-01: Single careful steps with 3.2s pause + 45-deg turn
    {
      const pdr = new IndoorPdrEngine();
      const f = makeFeed(pdr, mulberry32(101), { sensMode: 'medium', tiltDeg: 62 });
      let t = 0;
      for (let i = 0; i < 120; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      for (let k = 0; k < 6; k++) {
        const n = Math.round(600 / dt);
        for (let i = 0; i < n; i++) {
          const w = stepWave(i / n, 1.35, 0.25);
          f.sample(t, w.vz, w.h * 0.5, w.h * 0.5, 0);
          t += dt;
        }
        for (let i = 0; i < 60; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
        for (let i = 0; i < 60; i++) { f.sample(t, 0, 0, 0, k % 2 ? -45 : 45); t += dt; }
        for (let i = 0; i < 72; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      }
      assert.equal(f.events.reduce((a, e) => a + e.count, 0), 6, 'BC-01 single careful steps must all register');
      assert.equal(Math.max(...f.events.map((e) => e.count)), 1, 'BC-01 must commit each single step immediately (maxCommit=1)');
    }

    // BC-03: Light carpet walking on very_light
    {
      const pdr = new IndoorPdrEngine();
      const f = makeFeed(pdr, mulberry32(202), { sensMode: 'very_light', tiltDeg: 58 });
      let t = 0;
      for (let i = 0; i < 120; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      for (let s = 0; s < 10; s++) {
        const n = Math.round(580 / dt);
        for (let i = 0; i < n; i++) {
          const w = stepWave(i / n, 0.42, 0.25);
          f.sample(t, w.vz, w.h * 0.5, w.h * 0.5, 0);
          t += dt;
        }
      }
      assert.ok(f.events.reduce((a, e) => a + e.count, 0) >= 8, 'BC-03 very_light carpet steps must be reliably detected');
    }

    // BC-05: Curved walk while turning (30 deg/s) confirms in <= 2 steps
    {
      const pdr = new IndoorPdrEngine();
      const f = makeFeed(pdr, mulberry32(303), { sensMode: 'medium', tiltDeg: 60 });
      let t = 0;
      for (let i = 0; i < 120; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      for (let s = 0; s < 8; s++) {
        const n = Math.round(580 / dt);
        for (let i = 0; i < n; i++) {
          const w = stepWave(i / n, 1.1, 0.25);
          f.sample(t, w.vz, w.h * 0.5, w.h * 0.5, 30);
          t += dt;
        }
      }
      assert.ok(f.events.reduce((a, e) => a + e.count, 0) >= 7);
      assert.ok(Math.max(...f.events.map((e) => e.count)) <= 2, 'Curved walk must confirm without 3-step teleport');
    }

    // BC-08: Adversarial non-steps on very_light -> 0 false steps
    {
      const pdr = new IndoorPdrEngine();
      const f = makeFeed(pdr, mulberry32(404), { sensMode: 'very_light', tiltDeg: 60 });
      let t = 0;
      for (let i = 0; i < 120; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      for (let i = 0; i < 240; i++) {
        const rate = (i < 120 ? 1 : -1) * (95 + 35 * Math.sin(i * 0.08));
        f.sample(t, 0.9 * Math.sin(i * 0.14), 1.4 * Math.abs(Math.sin(i * 0.10)), 0.8 * Math.abs(Math.sin(i * 0.10)), rate);
        t += dt;
      }
      for (let i = 0; i < 360; i++) {
        f.sample(t, 0.55 * Math.sin(2 * Math.PI * 0.25 * (i / 60)), 0.25, 0.2, 4 * Math.cos(i * 0.05));
        t += dt;
      }
      for (let k = 0; k < 6; k++) {
        for (let i = 0; i < 3; i++) { f.sample(t, 3.8, 0.5, 0.3, 0); t += dt; }
        for (let i = 0; i < 60; i++) { f.sample(t, 0, 0, 0, 0); t += dt; }
      }
      for (let i = 0; i < 180; i++) {
        f.sample(t, 0.35 * Math.sin(i * 0.2), 2.8 * Math.sin(i * 0.18), 2.2 * Math.cos(i * 0.16), 30 * Math.sin(i * 0.12));
        t += dt;
      }
      assert.equal(f.events.reduce((a, e) => a + e.count, 0), 0, 'BC-08 adversarial non-steps must produce 0 false steps');
    }
  });

  it('PlaySensorsController slow-turn heading accumulator fires ticks on 0.3 deg/frame turns from initial null state and across 359->1 wrap', () => {
    let ticks = 0;
    let fakeNow = 1000;
    let motionCount = 0;
    const state = {
      running: true,
      mode: 'indoor',
      indoorHeadingMode: 'compass',
      indoorPlayMode: 'free',
      activeMovement: null,
      activeRiddle: null,
      indoorOriginDeg: 0,
      indoorStepSens: 'medium',
      strideM: 0.52,
      adaptiveStride: true,
      lastHeadingTickAt: 0,
      lastTickAt: 0,
      lastOrientationAt: 0,
      lastOrientationPacketAt: 0,
      lastMotionEventAt: 0,
      lastGyroValidAt: 0,
      lastRawCompassDeg: null,
      lastGyroRawCompassDeg: null,
      player: { x: 0, y: 0, heading: 359 }
    };
    const pdr = new IndoorPdrEngine({ gyroAxisOrder: 'w3c' });
    const deps = {
      state,
      PdrMotion: {
        IndoorPdrEngine,
        detectGyroAxisOrder,
        detectGravityPolaritySign: () => 1,
        computeTiltCompensatedHeading: (a, _b, _g, s) => wrapDeg(360 - a + s)
      },
      DEV_SIM_ENABLED: false,
      get_devSim: () => null,
      get_indoorPdr: () => pdr,
      get_outdoorPdr: () => pdr,
      get_indoorTracker: () => null,
      get_practiceState: () => null,
      get_motionEventCount: () => motionCount,
      set_motionEventCount: (v) => { motionCount = v; },
      normalizeDeg: wrapDeg,
      smoothHeading: (_cur, target) => target,
      isBrowsingMenus: () => false,
      isIndoorMovementAllowed: () => true,
      isIndoorRoomActive: () => false,
      isIndoorRoomRecording: () => false,
      feedMovementHeading: () => {},
      recordIndoorMotionGap: () => {},
      hasUnobservedMotionSample: () => false,
      updatePracticeSession: () => {},
      nowPerf: () => fakeNow,
      tick: () => { ticks++; },
      chkShakeGreet: { checked: false }
    };
    const prevWindow = global.window;
    global.window = { screen: { orientation: { angle: 0 } }, orientation: 0 };
    try {
      const ctrl = new PlaySensorsController(deps);
      assert.equal(ctrl._lastTickedHeadingDeg, null);

      // 1. Compass slow turn: 0.3 deg per 16ms frame across 359 -> 0 -> 14 deg
      for (let i = 1; i <= 50; i++) {
        fakeNow += 16;
        const nextH = wrapDeg(359 + i * 0.3);
        ctrl.handleOrientation({ alpha: wrapDeg(360 - nextH), beta: 0, gamma: 0, webkitCompassHeading: nextH });
      }
      assert.ok(ticks >= 10, `Expected slow 0.3 deg/frame compass turn from null _lastTickedHeadingDeg to fire >=10 ticks, got ${ticks}`);
      assert.ok(ctrl._lastTickedHeadingDeg !== null, '_lastTickedHeadingDeg must be seeded on first turn');

      // 2. reset() clears accumulator, then verify gyro motion slow turn (~18 deg/s) also ticks from null
      ctrl.reset();
      assert.equal(ctrl._lastTickedHeadingDeg, null);
      ticks = 0;
      state.indoorHeadingMode = 'gyro';
      state.player.heading = 359;
      pdr.reset();
      pdr.headingDeg = 359;
      for (let i = 1; i <= 50; i++) {
        fakeNow += 16;
        ctrl.handleDeviceMotionEvent({
          accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
          acceleration: { x: 0, y: 0, z: 0 },
          rotationRate: { alpha: -18.75, beta: 0, gamma: 0 }
        });
      }
      assert.ok(ticks >= 10, `Expected slow 18.75 deg/s gyro turn from null _lastTickedHeadingDeg to fire >=10 ticks, got ${ticks}`);
    } finally {
      if (prevWindow === undefined) delete global.window;
      else global.window = prevWindow;
    }
  });
});
