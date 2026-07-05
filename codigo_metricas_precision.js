// Métricas de presición
var dataset = ee.ImageCollection("GOOGLE/SATELLITE_EMBEDDING/V1/ANNUAL")
  .filterDate('2024-01-01', '2024-01-02')
  .filterBounds(aoiLambayeque);

var imageAlpha = dataset.mosaic().clip(aoiLambayeque);

var samples = imageAlpha.sampleRegions({
  collection: etiquetas,
  properties: ['clase'],
  scale: 20,
});

// ============= DIVISIÓN DE LOS DATOS =============
// División anterior a nivel de píxel (no utilizada).
// Al provenir varios píxeles del mismo polígono, entrenamiento y validación compartirán información, produciendo una evaluación sobreoptimista.
/*
var withRandom = samples.randomColumn('random');
var split = 0.7;
var trainingSamples = withRandom.filter(ee.Filter.lt('random', split));
var validationSamples = withRandom.filter(ee.Filter.gte('random', split));
*/

var etiquetasConId = etiquetas.randomColumn('random');
var split = 0.7;
var polygonsTrain = etiquetasConId.filter(ee.Filter.lt('random', split));
var polygonsVal = etiquetasConId.filter(ee.Filter.gte('random', split));

var trainingSamples = imageAlpha.sampleRegions({
  collection: polygonsTrain,
  properties: ['clase'],
  scale: 20
});

var validationSamples = imageAlpha.sampleRegions({
  collection: polygonsVal,
  properties: ['clase'],
  scale: 20
});

print('Total de muestras:', samples.size());
print('Muestras de entrenamiento:', trainingSamples.size());
print('Muestras de validación:', validationSamples.size());

// ============= ENTRENAMIENTO DEL MODELO =============
// Entrenar el clasificador utilizando únicamente las muestras de entrenamiento.
var classifier = ee.Classifier.smileRandomForest(200).train({
  features: trainingSamples,
  classProperty: 'clase',
  inputProperties: imageAlpha.bandNames()
});

// ============= VALIDACIÓN DEL MODELO =============
// Clasificar las muestras de validación.
var validation = validationSamples.classify(classifier);

// Calcular métricas de desempeño.
var confusionMatrix = validation.errorMatrix('clase', 'classification');
var overallAccuracy = confusionMatrix.accuracy();          // Precisión global.
var kappa = confusionMatrix.kappa();                       // Acuerdo corregido por azar.
var consumersAccuracy = confusionMatrix.consumersAccuracy(); // Precisión del usuario.
var producersAccuracy = confusionMatrix.producersAccuracy(); // Precisión del productor.

// ============= RESULTADOS DE VALIDACIÓN =============
print('=== MÉTRICAS DE PRECISIÓN DEL MODELO ===');
print('Matriz de Confusión:', confusionMatrix);
print('Precisión Global (%):', overallAccuracy.multiply(100));
print('Coeficiente Kappa:', kappa);
print('Precisión del Usuario por clase (%):', consumersAccuracy.multiply(100));
print('Precisión del Productor por clase (%):', producersAccuracy.multiply(100));

// Extraer los valores de la matriz de confusión.
var array = confusionMatrix.array();

var tn = array.get([0, 0]);  // No agrícola correctamente clasificada.
var fp = array.get([0, 1]);  // No agrícola clasificada como agrícola.
var fn = array.get([1, 0]);  // Agrícola clasificada como no agrícola.
var tp = array.get([1, 1]);  // Agrícola correctamente clasificada.

// Calcular F1-Score para cada clase.
var precisionNoAgricola = tn.divide(tn.add(fp));
var recallNoAgricola = tn.divide(tn.add(fn));
var f1NoAgricola = precisionNoAgricola.multiply(recallNoAgricola).multiply(2)
  .divide(precisionNoAgricola.add(recallNoAgricola));

var precisionAgricola = tp.divide(tp.add(fp));
var recallAgricola = tp.divide(tp.add(fn));
var f1Agricola = precisionAgricola.multiply(recallAgricola).multiply(2)
  .divide(precisionAgricola.add(recallAgricola));

print('=== MÉTRICAS DETALLADAS ===');
print('F1-Score Clase No Agrícola:', f1NoAgricola);
print('F1-Score Clase Agrícola:', f1Agricola);

// Calcular errores de omisión y comisión.
var omissionErrorNoAgricola = fn.divide(tn.add(fn)).multiply(100);
var commissionErrorNoAgricola = fp.divide(tn.add(fp)).multiply(100);

var omissionErrorAgricola = fn.divide(tp.add(fn)).multiply(100);
var commissionErrorAgricola = fp.divide(tp.add(fp)).multiply(100);

print('=== ERRORES POR CLASE ===');
print('Error de Omisión No Agrícola (%):', omissionErrorNoAgricola);
print('Error de Comisión No Agrícola (%):', commissionErrorNoAgricola);
print('Error de Omisión Agrícola (%):', omissionErrorAgricola);
print('Error de Comisión Agrícola (%):', commissionErrorAgricola);

// ============= CLASIFICACIÓN DEL ÁREA DE ESTUDIO =============
// Aplicar el modelo a toda el área de estudio.
var classified = imageAlpha.classify(classifier);

// ============= VISUALIZACIÓN =============
var sentinel = ee.ImageCollection("COPERNICUS/S2_SR_HARMONIZED")
  .filterDate('2024-01-01', '2024-01-02')
  .filterBounds(aoiLambayeque);

var visParamsSentinel = {
  bands: ['B4', 'B3', 'B2'],
  min: 0,
  max: 3000,
  gamma: 1.2
};

var imageSentinel = sentinel.mosaic().clip(aoiLambayeque);

// Agregar capas al mapa.
Map.addLayer(imageSentinel, visParamsSentinel, 'Sentinel-2');
Map.addLayer(classified, {min:0, max:1, palette:['red','green']}, 'Clasificación');

Map.addLayer(trainingSamples, {color: 'blue'}, 'Muestras Entrenamiento');
Map.addLayer(validationSamples, {color: 'yellow'}, 'Muestras Validación');

// ============= ESTADÍSTICAS DE ÁREA =============
// Calcular el área clasificada como agrícola.
var areaImage = classified.eq(1).multiply(ee.Image.pixelArea());

var areaAgricola = areaImage.reduceRegion({
  reducer: ee.Reducer.sum(),
  geometry: aoiLambayeque,
  scale: 20,
  maxPixels: 1e9
});

// Calcular el área total del área de estudio.
var areaTotal = ee.Image.pixelArea().reduceRegion({
  reducer: ee.Reducer.sum(),
  geometry: aoiLambayeque,
  scale: 20,
  maxPixels: 1e9
});

// Convertir las áreas a hectáreas.
var areaTotalHa = ee.Number(areaTotal.get('area')).divide(10000);
var areaAgricolaHa = ee.Number(areaAgricola.get('classification')).divide(10000);

print('=== ESTADÍSTICAS DE ÁREA ===');
print('Área total (hectáreas):', areaTotalHa);
print('Área agrícola (hectáreas):', areaAgricolaHa);

// Calcular el porcentaje de cobertura por clase.
var porcentajeAgricola = areaAgricolaHa.divide(areaTotalHa).multiply(100);
var porcentajeNoAgricola = ee.Number(100).subtract(porcentajeAgricola);

print('Porcentaje de cobertura agrícola (%):', porcentajeAgricola);
print('Porcentaje de cobertura no agrícola (%):', porcentajeNoAgricola);

Map.centerObject(aoiLambayeque, 11);

// ============= EXPORTACIÓN =============
/*
Export.image.toDrive({
  image: classified,
  description: 'Clasificacion_AlphaEarth_Lambayeque_2024',
  folder: 'GEE_Exports',
  region: aoiLambayeque,
  scale: 20,
  crs: 'EPSG:4326',
  maxPixels: 1e9
});
*/

// Crear una tabla con las métricas principales.

/*
var metricsTable = ee.FeatureCollection([
  ee.Feature(null, {
    'metrica': 'Precision_Global',
    'valor': overallAccuracy.multiply(100)
  }),
  ee.Feature(null, {
    'metrica': 'Coeficiente_Kappa',
    'valor': kappa
  })
]);

Export.table.toDrive({
  collection: metricsTable,
  description: 'Metricas_Precision_Modelo',
  folder: 'GEE_Exports',
  fileFormat: 'CSV'
});
*/
// A partir de la corrección de la de muestras de entrenamiento y validación:
// Total de muestras:
// 51321
// Muestras de entrenamiento:
// 40116
// Muestras de validación:
// 11205
// === MÉTRICAS DE PRECISIÓN DEL MODELO ===
// Matriz de Confusión:
// [[7352,119],[518,3216]]
// Precisión Global (%):
// 94.31503792949576
// Coeficiente Kappa:
// 0.8685584872776719
// Precisión del Usuario por clase (%):
// [[93.41804320203305,96.43178410794603]]
// 0:
// [93.41804320203305,96.43178410794603]
// 0:
// 93.41804320203305
// 1:
// 96.43178410794603
// Precisión del Productor por clase (%):
// [[98.4071744077098],[86.12747723620782]]
// === MÉTRICAS DETALLADAS ===
// F1-Score Clase No Agrícola:
// 0.9584772830975817
// F1-Score Clase Agrícola:
// 0.9098882444475881
// === ERRORES POR CLASE ===
// Error de Omisión No Agrícola (%):
// 6.5819567979669635
// Error de Comisión No Agrícola (%):
// 1.5928255922901886
// Error de Omisión Agrícola (%):
// 13.87252276379218
// Error de Comisión Agrícola (%):
// 3.5682158920539733
// === ESTADÍSTICAS DE ÁREA ===
// Área total (hectáreas):
// 1467943.730402664
// Área agrícola (hectáreas):
// 74864.12916188137
// Porcentaje de cobertura agrícola (%):
// 5.09993180333501
// Porcentaje de cobertura no agrícola (%):
// 94.90006819666407
