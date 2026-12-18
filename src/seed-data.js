// Catálogo inicial de Nuvora. Edita este archivo y ejecuta `npm run reset-db`
// para regenerar la base de datos con tus propios productos.

export const categories = [
  { slug: 'tecnologia', name: 'Tecnología', emoji: '🎧', color: '#4f46e5', description: 'Gadgets y accesorios que facilitan tu día.' },
  { slug: 'hogar', name: 'Hogar y cocina', emoji: '🍳', color: '#d97706', description: 'Todo para un hogar cómodo y funcional.' },
  { slug: 'moda', name: 'Moda', emoji: '👟', color: '#db2777', description: 'Básicos y tendencias para tu estilo.' },
  { slug: 'belleza', name: 'Belleza y cuidado', emoji: '✨', color: '#9333ea', description: 'Rutinas y accesorios de belleza.' },
  { slug: 'deportes', name: 'Deportes y aire libre', emoji: '🏃', color: '#0891b2', description: 'Equipo para moverte y disfrutar al aire libre.' },
  { slug: 'juguetes', name: 'Juguetes y niños', emoji: '🧸', color: '#ea580c', description: 'Juego, creatividad y aprendizaje.' },
  { slug: 'mascotas', name: 'Mascotas', emoji: '🐾', color: '#65a30d', description: 'Consentidos, cómodos y felices.' },
  { slug: 'supermercado', name: 'Supermercado', emoji: '🛒', color: '#e11d48', description: 'Despensa y antojos para todos los días.' },
];

// Cupones de ejemplo.
// max_uses / per_user_limit: 0 = sin límite. expires_at: null = sin caducidad.
export const coupons = [
  { code: 'BIENVENIDA10', type: 'percent', value: 10, min_subtotal: 30, active: 1, description: '10% de descuento en tu primera compra (mínimo $30).', expires_at: null, max_uses: 500, per_user_limit: 1 },
  { code: 'ENVIOGRATIS', type: 'fixed', value: 6.9, min_subtotal: 20, active: 1, description: 'Envío gratis en compras desde $20.', expires_at: null, max_uses: 0, per_user_limit: 0 },
];

// `query` solo se usa para descargar las fotos con scripts/fetch-images.mjs.
export const products = [
  // ── Tecnología ──────────────────────────────────────────────
  {
    slug: 'audifonos-inalambricos-pro', name: 'Audífonos inalámbricos Pro con cancelación de ruido', cat: 'tecnologia',
    price: 79.99, compare: 119.99, stock: 24, sold: 312, badge: 'Top ventas', featured: 1, query: 'wireless headphones product',
    description: 'Sumérgete en tu música con cancelación activa de ruido, hasta 30 horas de batería con el estuche de carga y un sonido equilibrado que resalta cada detalle. Su diseño ligero y las almohadillas suaves los hacen cómodos durante todo el día.',
    features: ['Cancelación activa de ruido (ANC)', 'Hasta 30 h de batería con estuche', 'Bluetooth 5.3 con emparejamiento rápido', 'Resistentes al agua y al sudor (IPX4)'],
  },
  {
    slug: 'smartwatch-deportivo-gps', name: 'Smartwatch deportivo con GPS integrado', cat: 'tecnologia',
    price: 149, compare: 189, stock: 15, sold: 168, badge: '', featured: 1, query: 'smartwatch fitness watch',
    description: 'Monitorea tu frecuencia cardíaca, oxígeno en sangre, sueño y más de 100 modos deportivos. Pantalla AMOLED brillante, GPS integrado y batería de hasta 10 días para acompañarte en cada entrenamiento.',
    features: ['GPS integrado y 100+ modos deportivos', 'Monitor de sueño y frecuencia cardíaca', 'Pantalla AMOLED 1.43" siempre visible', 'Batería de hasta 10 días'],
  },
  {
    slug: 'bocina-bluetooth-portatil', name: 'Bocina Bluetooth portátil resistente al agua', cat: 'tecnologia',
    price: 39.99, compare: 54.99, stock: 32, sold: 245, badge: '', featured: 0, query: 'portable bluetooth speaker',
    description: 'Sonido potente de 360° con graves profundos en un formato compacto que cabe en cualquier mochila. Resistente al agua (IPX7) y con 14 horas de reproducción para llevar la fiesta a donde vayas.',
    features: ['Sonido envolvente 360° de 20 W', 'Resistente al agua IPX7', 'Hasta 14 horas de reproducción', 'Emparejamiento estéreo entre dos bocinas'],
  },
  {
    slug: 'teclado-mecanico-rgb', name: 'Teclado mecánico inalámbrico RGB', cat: 'tecnologia',
    price: 89.5, compare: null, stock: 18, sold: 96, badge: 'Nuevo', featured: 0, query: 'mechanical keyboard rgb',
    description: 'Teclas mecánicas táctiles con switches intercambiables en caliente, iluminación RGB personalizable y conexión triple (Bluetooth, 2.4 GHz y USB-C). La opción perfecta para trabajar y jugar.',
    features: ['Switches intercambiables en caliente', 'Conexión triple: Bluetooth, 2.4 GHz y USB-C', 'Iluminación RGB personalizable', 'Batería de 4000 mAh'],
  },
  {
    slug: 'camara-instantanea-retro', name: 'Cámara instantánea retro', cat: 'tecnologia',
    price: 69.99, compare: 84.99, stock: 5, sold: 134, badge: '', featured: 0, query: 'instant camera retro',
    description: 'Captura recuerdos al instante con esta cámara de diseño vintage. Incluye lente con enfoque automático, flash integrado y espejo para selfies. Revela fotografías de bolsillo en segundos.',
    features: ['Revelado instantáneo en segundos', 'Flash automático y espejo para selfies', 'Lente con enfoque automático', 'Incluye correa y 10 hojas de película'],
  },
  {
    slug: 'mouse-inalambrico-ergonomico', name: 'Mouse inalámbrico ergonómico silencioso', cat: 'tecnologia',
    price: 24.99, compare: 34.99, stock: 40, sold: 198, badge: '', featured: 0, query: 'wireless mouse computer',
    description: 'Diseño vertical que reduce la tensión de la muñeca y clics silenciosos para un uso cómodo durante horas. Conexión inalámbrica estable y batería recargable de larga duración.',
    features: ['Diseño ergonómico vertical', 'Clics silenciosos', 'Batería recargable de hasta 60 días', 'Compatible con Windows, macOS y Linux'],
  },

  // ── Hogar y cocina ──────────────────────────────────────────
  {
    slug: 'freidora-de-aire-5l', name: 'Freidora de aire 5.5 L con 8 programas', cat: 'hogar',
    price: 99, compare: 139, stock: 14, sold: 287, badge: 'Top ventas', featured: 1, query: 'air fryer kitchen',
    description: 'Cocina crujiente y saludable con hasta un 85% menos de aceite. Capacidad familiar de 5.5 litros, 8 programas preestablecidos y canasta antiadherente fácil de limpiar.',
    features: ['Capacidad de 5.5 L para toda la familia', '8 programas de cocción preestablecidos', 'Canasta antiadherente lavable', 'Temporizador de 60 min y apagado automático'],
  },
  {
    slug: 'cafetera-espresso-compacta', name: 'Cafetera espresso compacta 15 bares', cat: 'hogar',
    price: 119, compare: 149, stock: 10, sold: 142, badge: '', featured: 1, query: 'espresso machine coffee',
    description: 'Prepara espresso, capuchino o latte como en tu cafetería favorita. Bomba italiana de 15 bares, espumador de leche integrado y depósito de agua extraíble de 1.2 L.',
    features: ['Bomba italiana de 15 bares', 'Espumador de leche integrado', 'Depósito de 1.2 L extraíble', 'Compatible con café molido y monodosis'],
  },
  {
    slug: 'set-sartenes-antiadherentes', name: 'Juego de sartenes antiadherentes (3 piezas)', cat: 'hogar',
    price: 59.9, compare: 79.9, stock: 20, sold: 156, badge: '', featured: 0, query: 'frying pans cookware',
    description: 'Tres sartenes de distintos tamaños con recubrimiento antiadherente libre de PFOA y base de inducción de calentamiento rápido. Aptas para todo tipo de estufa, incluso inducción.',
    features: ['3 tamaños: 20, 24 y 28 cm', 'Recubrimiento libre de PFOA', 'Base compatible con inducción', 'Mangos ergonómicos que no se calientan'],
  },
  {
    slug: 'lampara-de-mesa-nordica', name: 'Lámpara de mesa nórdica con luz cálida', cat: 'hogar',
    price: 34.5, compare: null, stock: 26, sold: 88, badge: 'Nuevo', featured: 0, query: 'table lamp minimalist',
    description: 'Una pieza de diseño escandinavo que aporta calidez a cualquier rincón. Pantalla de lino, base de madera natural y luz LED regulable en tres intensidades.',
    features: ['Diseño nórdico en madera y lino', 'Luz LED regulable en 3 intensidades', 'Bajo consumo energético', 'Cable de 1.5 m con interruptor'],
  },
  {
    slug: 'licuadora-vaso-vidrio', name: 'Licuadora de vaso de vidrio 1.5 L', cat: 'hogar',
    price: 49.99, compare: 64.99, stock: 22, sold: 131, badge: '', featured: 0, query: 'smoothie blender fruit',
    description: 'Motor potente de 1000 W y cuchillas de acero inoxidable de seis hojas para smoothies, salsas y hielo picado. Vaso de vidrio resistente de 1.5 L con tapa dosificadora.',
    features: ['Motor de 1000 W', 'Vaso de vidrio de 1.5 L', '6 cuchillas de acero inoxidable', '2 velocidades y función pulse'],
  },
  {
    slug: 'set-tazas-ceramica', name: 'Set de 4 tazas de cerámica artesanal', cat: 'hogar',
    price: 28, compare: null, stock: 30, sold: 74, badge: '', featured: 0, query: 'ceramic coffee mugs handmade',
    description: 'Tazas de cerámica hechas a mano con esmalte mate en tonos tierra. Cada pieza es única, apta para microondas y lavavajillas, con capacidad de 350 ml.',
    features: ['4 piezas de cerámica artesanal', 'Capacidad de 350 ml', 'Aptas para microondas y lavavajillas', 'Esmalte mate en tonos neutros'],
  },

  // ── Moda ────────────────────────────────────────────────────
  {
    slug: 'tenis-urbanos-blancos', name: 'Tenis urbanos blancos de piel vegana', cat: 'moda',
    price: 64.99, compare: 89.99, stock: 28, sold: 221, badge: 'Top ventas', featured: 1, query: 'white sneakers shoes',
    description: 'Un básico versátil que combina con todo. Confeccionados en piel vegana de alta calidad, con plantilla acolchada y suela de goma antideslizante para caminar todo el día.',
    features: ['Piel vegana de alta calidad', 'Plantilla acolchada extraíble', 'Suela de goma antideslizante', 'Diseño unisex minimalista'],
  },
  {
    slug: 'chamarra-mezclilla-clasica', name: 'Chamarra de mezclilla clásica', cat: 'moda',
    price: 54, compare: 72, stock: 17, sold: 143, badge: '', featured: 0, query: 'denim jacket fashion',
    description: 'Corte clásico relajado en mezclilla resistente de algodón con lavado medio. Perfecta para media estación, con bolsillos frontales y botones metálicos.',
    features: ['100% algodón de mezclilla', 'Corte clásico unisex', '4 bolsillos funcionales', 'Lavado medio resistente'],
  },
  {
    slug: 'bolso-tote-lona', name: 'Bolso tote de lona resistente', cat: 'moda',
    price: 29.99, compare: null, stock: 35, sold: 187, badge: '', featured: 0, query: 'canvas tote bag',
    description: 'Amplio, ligero y resistente: cabe tu laptop de 15", tus libros y todo lo esencial. Lona de algodón grueso con asas reforzadas y bolsillo interior.',
    features: ['Lona de algodón de 340 g', 'Bolsillo interior con cierre', 'Asas reforzadas de 65 cm', 'Capacidad para laptop de 15"'],
  },
  {
    slug: 'lentes-de-sol-polarizados', name: 'Lentes de sol polarizados UV400', cat: 'moda',
    price: 34.99, compare: 49.99, stock: 24, sold: 162, badge: '', featured: 0, query: 'sunglasses product',
    description: 'Armazón ligero y resistente con lentes polarizados que eliminan el reflejo y protegen al 100% de los rayos UVA y UVB. Incluye estuche rígido y paño de limpieza.',
    features: ['Lentes polarizados con protección UV400', 'Armazón ultraligero TR90', 'Bisagras flexibles', 'Incluye estuche y paño'],
  },
  {
    slug: 'sudadera-con-capucha', name: 'Sudadera con capucha premium', cat: 'moda',
    price: 44.9, compare: 59.9, stock: 21, sold: 129, badge: '', featured: 0, query: 'hoodie sweatshirt',
    description: 'Felpa perchada de algodón y poliéster con interior suave y abrigador. Corte moderno, capucha forrada y bolsillo canguro. Tu compañera para los días frescos.',
    features: ['Felpa perchada suave', 'Corte moderno unisex', 'Capucha forrada con cordón', 'Puños y cintura elásticos'],
  },

  // ── Belleza y cuidado ───────────────────────────────────────
  {
    slug: 'rutina-skincare-4-pasos', name: 'Rutina de skincare de 4 pasos', cat: 'belleza',
    price: 42, compare: 55, stock: 19, sold: 204, badge: 'Top ventas', featured: 1, query: 'skincare products flatlay',
    description: 'Todo lo que tu piel necesita: limpiador suave, tónico equilibrante, sérum de ácido hialurónico y crema hidratante. Fórmulas veganas y libres de crueldad animal.',
    features: ['Limpiador, tónico, sérum y crema', 'Ácido hialurónico y niacinamida', 'Fórmulas veganas y cruelty-free', 'Apta para todo tipo de piel'],
  },
  {
    slug: 'secador-cabello-ionico', name: 'Secador de cabello iónico 1800 W', cat: 'belleza',
    price: 58.99, compare: 79.99, stock: 13, sold: 97, badge: '', featured: 0, query: 'hair dryer',
    description: 'Seca más rápido y con menos frizz gracias a su tecnología iónica. Motor de 1800 W, 3 niveles de temperatura, 2 velocidades y boquilla concentradora para un acabado profesional.',
    features: ['Tecnología iónica anti-frizz', 'Motor de 1800 W', '3 temperaturas y 2 velocidades', 'Boquilla concentradora y difusor'],
  },
  {
    slug: 'perfume-citrico-unisex', name: 'Perfume cítrico unisex 100 ml', cat: 'belleza',
    price: 49, compare: 65, stock: 16, sold: 118, badge: '', featured: 0, query: 'perfume bottle luxury',
    description: 'Una fragancia fresca y luminosa con notas de bergamota, limón siciliano y un fondo suave de cedro y almizcle. Larga duración en un frasco elegante de 100 ml.',
    features: ['Notas de bergamota, limón y cedro', 'Duración de 8 a 10 horas', 'Frasco de 100 ml', 'Apto para todo género'],
  },
  {
    slug: 'cepillo-dental-electrico', name: 'Cepillo dental eléctrico recargable', cat: 'belleza',
    price: 39.99, compare: 54.99, stock: 23, sold: 151, badge: '', featured: 0, query: 'electric toothbrush',
    description: 'Limpieza profunda con 5 modos de cepillado y temporizador de 2 minutos. Cabezales suaves, base de carga USB-C y batería para hasta 30 días de uso.',
    features: ['5 modos de cepillado', 'Temporizador de 2 minutos con aviso', 'Batería de hasta 30 días', 'Incluye 3 cabezales de repuesto'],
  },
  {
    slug: 'set-brochas-maquillaje', name: 'Set de 12 brochas de maquillaje', cat: 'belleza',
    price: 22.5, compare: 32.5, stock: 37, sold: 173, badge: '', featured: 0, query: 'makeup brushes set',
    description: 'Doce brochas de cerdas sintéticas ultra suaves para rostro y ojos, con mangos de bambú y estuche de transporte. Cobertura uniforme y fácil de limpiar.',
    features: ['12 brochas para rostro y ojos', 'Cerdas sintéticas ultra suaves', 'Mangos de bambú', 'Incluye estuche de transporte'],
  },

  // ── Deportes y aire libre ───────────────────────────────────
  {
    slug: 'tapete-yoga-antideslizante', name: 'Tapete de yoga antideslizante 6 mm', cat: 'deportes',
    price: 27.99, compare: 36.99, stock: 29, sold: 164, badge: '', featured: 0, query: 'yoga mat',
    description: 'Mayor agarre y confort en cada postura. Espesor de 6 mm que protege rodillas y articulaciones, superficie antideslizante por ambas caras y correa de transporte incluida.',
    features: ['Grosor de 6 mm', 'Antideslizante por ambas caras', 'Material TPE libre de látex', 'Incluye correa de transporte'],
  },
  {
    slug: 'botella-termica-acero', name: 'Botella térmica de acero 1 L', cat: 'deportes',
    price: 23.9, compare: 31.9, stock: 45, sold: 233, badge: 'Top ventas', featured: 0, query: 'insulated water bottle',
    description: 'Mantiene tus bebidas frías hasta 24 horas o calientes hasta 12. Acero inoxidable de doble pared, tapa a prueba de derrames y asa práctica para llevar.',
    features: ['Acero inoxidable de doble pared', 'Frío 24 h / caliente 12 h', 'Capacidad de 1 litro', 'Libre de BPA'],
  },
  {
    slug: 'mancuernas-ajustables', name: 'Mancuernas ajustables 2 × 10 kg', cat: 'deportes',
    price: 119, compare: 149, stock: 4, sold: 67, badge: '', featured: 1, query: 'dumbbell weights pair fitness',
    description: 'Entrena en casa con dos mancuernas que ajustan su peso de 2.5 a 10 kg cada una con un giro. Recubrimiento antirrodante y diseño compacto para guardar fácilmente.',
    features: ['Peso ajustable de 2.5 a 10 kg c/u', 'Sistema de ajuste rápido por giro', 'Recubrimiento antirrodante', 'Incluye guía de ejercicios'],
  },
  {
    slug: 'mochila-senderismo-30l', name: 'Mochila de senderismo impermeable 30 L', cat: 'deportes',
    price: 64.5, compare: 84.5, stock: 14, sold: 92, badge: '', featured: 0, query: 'hiking backpack outdoors',
    description: 'Compañera ideal para tus escapadas: 30 litros de capacidad, tela impermeable, espalda ventilada y funda de lluvia. Con bolsillos laterales para botella y compartimento para hidratación.',
    features: ['Capacidad de 30 L', 'Tela impermeable con funda de lluvia', 'Espalda acolchada y ventilada', 'Cinturón lumbar con bolsillos'],
  },
  {
    slug: 'cuerda-para-saltar', name: 'Cuerda para saltar con contador digital', cat: 'deportes',
    price: 16.99, compare: null, stock: 50, sold: 141, badge: '', featured: 0, query: 'jump rope fitness',
    description: 'Cardio divertido en cualquier lugar. Rodamientos de alta velocidad, cable ajustable de acero recubierto y contador digital de saltos, tiempo y calorías.',
    features: ['Contador digital de saltos y calorías', 'Rodamientos de alta velocidad', 'Cable ajustable de 3 m', 'Mangos antideslizantes'],
  },

  // ── Juguetes y niños ────────────────────────────────────────
  {
    slug: 'bloques-construccion-500', name: 'Set de bloques de construcción 500 piezas', cat: 'juguetes',
    price: 34.99, compare: 44.99, stock: 22, sold: 178, badge: 'Top ventas', featured: 1, query: 'building blocks toy',
    description: 'Estimula la creatividad con 500 piezas compatibles con las marcas más conocidas. Incluye figuras, ruedas, ventanas y una guía con ideas para construir sin límites.',
    features: ['500 piezas de colores variados', 'Compatible con bloques estándar', 'Incluye figuras y accesorios', 'Guía con 10 modelos para armar'],
  },
  {
    slug: 'rompecabezas-1000-piezas', name: 'Rompecabezas 1000 piezas de paisaje', cat: 'juguetes',
    price: 18.5, compare: null, stock: 31, sold: 103, badge: '', featured: 0, query: 'jigsaw puzzle',
    description: 'Un reto relajante para toda la familia. 1000 piezas de cartón grueso con acabado mate y un colorido paisaje de montaña. Incluye póster de referencia.',
    features: ['1000 piezas de cartón grueso', 'Acabado mate antirreflejante', 'Tamaño armado: 70 × 50 cm', 'Incluye póster de referencia'],
  },
  {
    slug: 'peluche-oso-gigante', name: 'Peluche oso gigante 90 cm', cat: 'juguetes',
    price: 39.99, compare: 54.99, stock: 11, sold: 86, badge: '', featured: 0, query: 'teddy bear plush',
    description: 'El abrazo más suave y grande que puedas imaginar. 90 centímetros de peluche hipoalergénico con relleno de fibra siliconada y acabado extra esponjoso.',
    features: ['90 cm de altura', 'Material hipoalergénico extra suave', 'Relleno de fibra siliconada', 'Lavable a mano'],
  },
  {
    slug: 'carro-control-remoto', name: 'Carro a control remoto todoterreno', cat: 'juguetes',
    price: 49.9, compare: 64.9, stock: 16, sold: 112, badge: '', featured: 0, query: 'remote control car toy',
    description: 'Velocidad, acción y diversión sin límites. Tracción 4×4, suspensión independiente, llantas todoterreno y batería recargable con hasta 30 minutos de juego.',
    features: ['Tracción 4×4 y suspensión independiente', 'Control remoto de 2.4 GHz', 'Velocidad máxima de 25 km/h', 'Batería recargable (30 min de juego)'],
  },
  {
    slug: 'kit-ciencia-ninos', name: 'Kit de ciencia para niños con 30 experimentos', cat: 'juguetes',
    price: 29.99, compare: 37.99, stock: 18, sold: 95, badge: 'Nuevo', featured: 0, query: 'science kit kids experiment',
    description: 'Aprende jugando con 30 experimentos seguros y divertidos: volcanes, cristales, electricidad estática y más. Incluye materiales, goggles y manual ilustrado en español.',
    features: ['30 experimentos guiados', 'Incluye goggles y materiales base', 'Manual ilustrado paso a paso', 'Recomendado de 8 a 12 años'],
  },

  // ── Mascotas ────────────────────────────────────────────────
  {
    slug: 'cama-ortopedica-perro', name: 'Cama ortopédica para perro mediano', cat: 'mascotas',
    price: 45, compare: 59, stock: 13, sold: 109, badge: '', featured: 0, query: 'dog bed pet',
    description: 'Descanso profundo y saludable para tu mejor amigo. Espuma viscoelástica de 8 cm que alivia las articulaciones, funda impermeable y extraíble con base antideslizante.',
    features: ['Espuma ortopédica de 8 cm', 'Funda impermeable y lavable', 'Base antideslizante', 'Tamaño ideal para razas medianas'],
  },
  {
    slug: 'comedero-automatico-6l', name: 'Comedero automático programable 6 L', cat: 'mascotas',
    price: 54.99, compare: 69.99, stock: 12, sold: 77, badge: '', featured: 0, query: 'pet food bowl automatic feeder',
    description: 'Olvídate de las comidas a deshora: programa hasta 4 comidas al día con porciones precisas. Depósito hermético de 6 L, grabadora de voz y respaldo con baterías.',
    features: ['Programación de hasta 4 comidas diarias', 'Porciones de 10 a 100 g', 'Grabadora de voz para llamar a tu mascota', 'Depósito hermético de 6 L'],
  },
  {
    slug: 'rascador-gatos-plataformas', name: 'Rascador para gatos con plataformas', cat: 'mascotas',
    price: 62, compare: 79, stock: 3, sold: 64, badge: '', featured: 0, query: 'cat tree scratching post',
    description: 'Un parque de diversiones para tu gato: tres plataformas, casita acolchada, hamaca y postes de sisal para rascar. Estructura estable en madera y peluche suave.',
    features: ['3 plataformas y casita acolchada', 'Postes de sisal resistentes', 'Hamaca suave y colgante de juego', 'Estructura estable antirrodante'],
  },
  {
    slug: 'kit-cepillado-mascotas', name: 'Kit de cepillado y aseo para mascotas', cat: 'mascotas',
    price: 19.99, compare: 26.99, stock: 34, sold: 121, badge: '', featured: 0, query: 'pet grooming dog brush',
    description: 'Todo para mantener a tu mascota limpia y feliz: cepillo deslanador, peine metálico, cortaúñas y cepillo de dientes con dedil. Ideal para perros y gatos.',
    features: ['Cepillo deslanador y peine metálico', 'Cortaúñas de acero inoxidable', 'Cepillo dental con dedil', 'Estuche de viaje incluido'],
  },
  {
    slug: 'fuente-agua-mascotas', name: 'Fuente de agua para mascotas 2.5 L', cat: 'mascotas',
    price: 32.5, compare: 42.5, stock: 20, sold: 88, badge: '', featured: 0, query: 'cat water fountain',
    description: 'Anima a tu mascota a beber más agua con un flujo continuo y silencioso. Filtro de triple capa, bomba ultrasilenciosa y depósito de 2.5 litros.',
    features: ['Depósito de 2.5 L', 'Bomba ultrasilenciosa (< 35 dB)', 'Filtro de carbón y resina de triple capa', 'Flujo ajustable en 3 niveles'],
  },

  // ── Supermercado ────────────────────────────────────────────
  {
    slug: 'cafe-grano-especialidad', name: 'Café en grano de especialidad 1 kg', cat: 'supermercado',
    price: 24.9, compare: 29.9, stock: 40, sold: 256, badge: 'Top ventas', featured: 1, query: 'coffee beans roasted',
    description: 'Granos de origen único tostados en lotes pequeños para un aroma intenso y notas a chocolate y avellana. Tueste medio ideal para espresso, prensa francesa o filtro.',
    features: ['100% arábica de origen único', 'Tueste medio artesanal', 'Notas a chocolate y avellana', 'Bolsa de 1 kg con válvula de frescura'],
  },
  {
    slug: 'set-tes-infusiones', name: 'Set de tés e infusiones (6 sabores)', cat: 'supermercado',
    price: 17.5, compare: null, stock: 38, sold: 93, badge: '', featured: 0, query: 'herbal tea leaves assortment',
    description: 'Una colección de seis mezclas naturales: verde, negro, manzanilla, hierbabuena, rooibos y frutos rojos. Hojas seleccionadas en bolsitas piramidales para una infusión perfecta.',
    features: ['6 variedades en bolsitas piramidales', 'Hojas naturales sin aromas artificiales', '60 bolsitas en total (10 por sabor)', 'Caja de regalo reutilizable'],
  },
  {
    slug: 'canasta-snacks-saludables', name: 'Canasta de snacks saludables', cat: 'supermercado',
    price: 29.99, compare: 38.99, stock: 25, sold: 104, badge: '', featured: 0, query: 'healthy snacks nuts fruits',
    description: 'Una selección práctica de botanas sin culpa: mix de frutos secos, chips de kale, barritas de avena, arándanos deshidratados y más. Ideal para la oficina o para regalar.',
    features: ['12 productos seleccionados', 'Sin azúcares añadidos ni conservadores', 'Mix de frutos secos, barritas y deshidratados', 'Caja de regalo incluida'],
  },
  {
    slug: 'chocolate-amargo-70', name: 'Chocolate amargo 70% cacao (pack 5 tabletas)', cat: 'supermercado',
    price: 14.9, compare: 18.9, stock: 48, sold: 137, badge: '', featured: 0, query: 'dark chocolate bar',
    description: 'Intenso, aromático y con el equilibrio justo de dulzor. Cinco tabletas de 80 g elaboradas con cacao de comercio justo, sin gluten y aptas para veganos.',
    features: ['5 tabletas de 80 g', '70% cacao de comercio justo', 'Sin gluten y vegano', 'Empaque resellable'],
  },
  {
    slug: 'aceite-oliva-extra-virgen', name: 'Aceite de oliva extra virgen 750 ml', cat: 'supermercado',
    price: 21.9, compare: 27.9, stock: 30, sold: 85, badge: '', featured: 0, query: 'olive oil bottle',
    description: 'Aceite de oliva extra virgen de primera presión en frío, con aroma afrutado y un ligero toque amargo y picante. Perfecto para ensaladas, pan y cocina diaria.',
    features: ['Primera presión en frío', 'Acidez máxima de 0.3%', 'Botella de vidrio oscuro de 750 ml', 'Cosecha temprana'],
  },
];

export const reviewPool = {
  names: ['María G.', 'Carlos R.', 'Lucía M.', 'Jorge T.', 'Ana P.', 'Diego S.', 'Sofía L.', 'Andrés V.', 'Valeria C.', 'Luis H.', 'Camila F.', 'Raúl B.', 'Fernanda N.', 'Iván D.', 'Paola E.'],
  comments: [
    'Llegó antes de lo esperado y tal cual se ve en las fotos. Muy buena calidad por el precio.',
    'Excelente compra, ya lo recomendé con mis amigos y familiares. Volveré a pedir sin duda.',
    'Cumple perfectamente lo que promete. El empaque llegó impecable y bien protegido.',
    'Me sorprendió la calidad de los materiales. Se siente mucho mejor de lo que esperaba.',
    'Muy buen producto y la atención al cliente fue de 10. Lo uso todos los días.',
    'Justo lo que necesitaba. La relación calidad-precio es inmejorable.',
    'Superó mis expectativas. El envío fue rápido y puntual.',
    'Buen acabado y fácil de usar. Le doy 5 estrellas porque realmente vale la pena.',
    'Segunda vez que compro aquí y todo sigue saliendo perfecto. Muy recomendable.',
    'Bastante contento con la compra. Le pondría un pero mínimo, pero en general excelente.',
  ],
};
