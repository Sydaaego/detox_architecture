// Original descriptions of common movements. See knowledge/README.md for the source register.
// null means contraindications have not been independently reviewed. Never interpret it as "none".
export const sources = {
  walk: 'https://www.nhs.uk/live-well/exercise/walking-for-health/',
  warm: 'https://www.nhs.uk/live-well/exercise/how-to-warm-up-before-exercising/',
  flexibility: 'https://www.nhs.uk/live-well/exercise/flexibility-exercises/',
  sitting: 'https://www.nhs.uk/live-well/exercise/sitting-exercises/',
  strength: 'https://www.nhs.uk/live-well/exercise/strength-exercises/',
};

function card(source: keyof typeof sources, equipment: 'chair'|'wall'|null, movement_pattern: string,
              muscles: string, name: string, technique: string) {
  return { source, equipment, movement_pattern, muscles, name, technique,
    contraindications: null, review: 'sample-only' as const };
}

export const exercises = {
  walk: card('walk', null, 'gait', 'ноги', 'Спокойная прогулка',
    'На знакомом ровном участке в удобной обуви. Шаг свободный, можно спокойно разговаривать.'),
  march: card('warm', null, 'march', 'ноги', 'Шаг на месте',
    'На ровном полу, с опорой на всю стопу. Руки двигаются свободно в такт шагу.'),
  heel: card('warm', null, 'heel-touch', 'голени', 'Касание пяткой',
    'По очереди ставить пятку чуть впереди, оставляя опорную ногу слегка согнутой.'),
  shoulder: card('warm', null, 'shoulder-roll', 'плечевой пояс', 'Круги плечами',
    'Небольшие плавные движения плечами вперёд и назад во время спокойного шага на месте.'),
  bend: card('flexibility', null, 'lateral-flexion', 'корпус', 'Наклон в сторону',
    'Стоя, стопы на ширине таза. Одна ладонь скользит вниз по бедру без рывка. Затем сменить сторону.'),
  seated: card('sitting', 'chair', 'hip-flexion', 'сгибатели бедра', 'Шаги сидя',
    'На устойчивом стуле без колёс, держась за края сиденья, по очереди немного приподнимать согнутые колени.'),
  ankle: card('sitting', 'chair', 'ankle-flexion', 'голени', 'Движение стопой',
    'Сидя на устойчивом стуле без колёс, слегка поднять прямую ногу. Медленно потянуть носок от себя и к себе. Сменить ногу.'),
  twist: card('sitting', 'chair', 'rotation', 'корпус', 'Повороты сидя',
    'Сидя на устойчивом стуле без колёс, стопы на полу. Плавно поворачивать плечи в обе стороны, сохраняя таз неподвижным.'),
  stand: card('strength', 'chair', 'squat', 'бёдра и ягодицы', 'Вставание со стула',
    'С устойчивого стула без колёс, стопы на полу. Слегка наклониться вперёд, плавно встать и медленно сесть.'),
  calf: card('strength', 'chair', 'plantar-flexion', 'икры', 'Подъём на носки',
    'Держась обеими руками за спинку устойчивого стула без колёс, медленно поднять и опустить пятки.'),
  push: card('strength', 'wall', 'horizontal-push', 'грудь и руки', 'Отжимание от стены',
    'Ладони на стене на высоте груди. Сохраняя корпус прямым, медленно согнуть руки и вернуться в исходное положение.'),
  stretch: card('flexibility', 'wall', 'calf-stretch', 'икры', 'Растяжка у стены',
    'Ладони на стене. Одну ногу отвести назад, обе пятки оставить на полу. Сменить сторону без рывка.'),
};
export type ExerciseId = keyof typeof exercises;
