(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PF2EBasicActionOutcomes = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BASIC_ACTION_OUTCOMES = {
    grapple: {
      ru: {
        summary: "Проверка Атлетики против КС Стойкости цели.",
        critSuccess: "Цель Захвачена (Restrained) до конца вашего следующего хода.",
        success: "Цель Захвачена (Grabbed) до конца вашего следующего хода.",
        failure: "Цель не захвачена; если вы уже держали её, вы отпускаете её.",
        critFailure: "Вы отпускаете цель; она может освободиться, схватить вас (Grabbed) или опрокинуть вас Ничком (Prone).",
      },
      en: {
        summary: "Athletics check against the target's Fortitude DC.",
        critSuccess: "The target is Restrained until the end of your next turn.",
        success: "The target is Grabbed until the end of your next turn.",
        failure: "You fail to grab the target; if you were already holding it, you release it.",
        critFailure: "You release the target; it can Escape, Grab you, or force you Prone.",
      },
    },
    trip: {
      ru: {
        summary: "Проверка Атлетики против КС Реакции цели.",
        critSuccess: "Цель падает Ничком (Prone) и получает 1d6 дробящего урона.",
        success: "Цель падает Ничком (Prone).",
        failure: "Без эффекта.",
        critFailure: "Вы теряете равновесие и сами падаете Ничком (Prone).",
      },
      en: {
        summary: "Athletics check against the target's Reflex DC.",
        critSuccess: "The target falls Prone and takes 1d6 bludgeoning damage.",
        success: "The target falls Prone.",
        failure: "No effect.",
        critFailure: "You lose your balance and fall Prone.",
      },
    },
    shove: {
      ru: {
        summary: "Проверка Атлетики против КС Стойкости цели.",
        critSuccess: "Вы толкаете цель до 10 фт. от себя и можете шагнуть вслед за ней.",
        success: "Вы толкаете цель на 5 фт. от себя и можете шагнуть вслед за ней.",
        failure: "Без эффекта.",
        critFailure: "Вы теряете равновесие и падаете Ничком (Prone).",
      },
      en: {
        summary: "Athletics check against the target's Fortitude DC.",
        critSuccess: "Push the target up to 10 feet away and you can Step after it.",
        success: "Push the target 5 feet away and you can Step after it.",
        failure: "No effect.",
        critFailure: "You lose your balance and fall Prone.",
      },
    },
    disarm: {
      ru: {
        summary: "Проверка Атлетики против КС Реакции цели; действие с признаком Атака.",
        critSuccess: "Вы выбиваете предмет из рук цели — он падает в её клетку.",
        success: "Хват цели ослаблен: -2 обстоятельства к атакам этим предметом и +2 к дальнейшим попыткам Разоружить; эффект длится до её действия Взаимодействия.",
        failure: "Без эффекта.",
        critFailure: "Вы теряете равновесие и Застигнуты врасплох (Off-Guard) до начала вашего следующего хода.",
      },
      en: {
        summary: "Athletics check against the target's Reflex DC; this is an Attack action.",
        critSuccess: "You knock the item from the target's grasp; it lands in its space.",
        success: "The target's grip is weakened: -2 circumstance to attacks with the item and +2 to further Disarm attempts until it Interacts to adjust its grip.",
        failure: "No effect.",
        critFailure: "You lose your balance and are Off-Guard until the start of your next turn.",
      },
    },
    reposition: {
      ru: {
        summary: "Проверка Атлетики против КС Стойкости цели; перемещение не провоцирует реакции за движение.",
        critSuccess: "Вы перемещаете цель до 10 фт. в пределах своей досягаемости.",
        success: "Вы перемещаете цель на 5 фт. в пределах своей досягаемости.",
        failure: "Без эффекта.",
        critFailure: "Вы теряете равновесие и Застигнуты врасплох (Off-Guard) до начала вашего следующего хода.",
      },
      en: {
        summary: "Athletics check against the target's Fortitude DC; this forced movement doesn't trigger reactions for movement.",
        critSuccess: "Move the target up to 10 feet within your reach.",
        success: "Move the target 5 feet within your reach.",
        failure: "No effect.",
        critFailure: "You lose your balance and are Off-Guard until the start of your next turn.",
      },
    },
    escape: {
      ru: {
        summary: "Проверка Атлетики, Акробатики или Безоружия против КС эффекта, удерживающего вас.",
        critSuccess: "Вы освобождаетесь и можете немедленно Переместиться (Stride) на 5 фт.",
        success: "Вы освобождаетесь.",
        failure: "Вы не смогли освободиться.",
        critFailure: "Вы не освобождаетесь и не можете повторять попытку Вырваться до следующего хода.",
      },
      en: {
        summary: "Athletics, Acrobatics, or unarmed attack check against the DC of the effect holding you.",
        critSuccess: "You get free and can immediately Stride up to 5 feet.",
        success: "You get free.",
        failure: "You fail to get free.",
        critFailure: "You remain held and can't attempt Escape again until your next turn.",
      },
    },
    "force-open": {
      ru: {
        summary: "Проверка Атлетики против КС объекта, замка или препятствия; обычно действие с признаком Атака.",
        critSuccess: "Вы открываете или ломаете преграду; ведущий определяет результат по её прочности.",
        success: "Вы открываете преграду либо наносите ей урон, если она слишком прочна.",
        failure: "Преграда не поддаётся.",
        critFailure: "Вы не справляетесь и можете повредить используемый инструмент или щит; ведущий определяет последствия.",
      },
      en: {
        summary: "Athletics check against the DC of the object, lock, or barrier; usually an Attack action.",
        critSuccess: "You open or break through the barrier; the GM determines the result from its durability.",
        success: "You open the barrier or damage it if it is too sturdy to open.",
        failure: "The barrier holds.",
        critFailure: "You fail and might damage the tool or shield used; the GM determines the consequence.",
      },
    },
    "tumble-through": {
      ru: {
        summary: "Проверка Акробатики против КС Реакции существа, сквозь клетку которого вы проходите.",
        critSuccess: "Вы проходите сквозь клетку существа, считая её трудной местностью.",
        success: "Вы проходите сквозь клетку существа, считая её трудной местностью.",
        failure: "Движение прерывается: вы не проходите сквозь клетку существа.",
        critFailure: "Движение прерывается: вы не проходите сквозь клетку существа.",
      },
      en: {
        summary: "Acrobatics check against the Reflex DC of a creature whose space you move through.",
        critSuccess: "You move through the creature's space, treating it as difficult terrain.",
        success: "You move through the creature's space, treating it as difficult terrain.",
        failure: "Your movement ends; you don't move through the creature's space.",
        critFailure: "Your movement ends; you don't move through the creature's space.",
      },
    },
    balance: {
      ru: {
        summary: "Проверка Акробатики, чтобы двигаться по узкой или неустойчивой поверхности.",
        critSuccess: "Вы сохраняете равновесие и двигаетесь с полной Скоростью.",
        success: "Вы сохраняете равновесие и двигаетесь с половиной Скорости.",
        failure: "Вы удерживаетесь, но не продвигаетесь.",
        critFailure: "Вы падаете и оказываетесь Ничком (Prone).",
      },
      en: {
        summary: "Acrobatics check to move across a narrow or unstable surface.",
        critSuccess: "You keep your balance and move at full Speed.",
        success: "You keep your balance and move at half Speed.",
        failure: "You keep your balance but make no progress.",
        critFailure: "You fall and land Prone.",
      },
    },
    "maneuver-in-flight": {
      ru: {
        summary: "Проверка Акробатики для сложного манёвра во время полёта; КС задаёт ведущий.",
        critSuccess: "Вы выполняете манёвр уверенно и сохраняете контроль над полётом.",
        success: "Вы выполняете манёвр.",
        failure: "Манёвр не удаётся; вы сохраняете прежний курс и высоту.",
        critFailure: "Манёвр провален; ведущий определяет опасное последствие для полёта.",
      },
      en: {
        summary: "Acrobatics check to perform a difficult aerial maneuver; the GM sets the DC.",
        critSuccess: "You execute the maneuver cleanly and maintain control of your flight.",
        success: "You perform the maneuver.",
        failure: "The maneuver fails; you keep your previous course and altitude.",
        critFailure: "The maneuver fails; the GM determines a dangerous consequence for your flight.",
      },
    },
    climb: {
      ru: {
        summary: "Проверка Атлетики для подъёма по склону или поверхности с зацепами.",
        critSuccess: "Вы поднимаетесь на 5 фт. и сохраняете надёжную опору.",
        success: "Вы поднимаетесь на 5 фт.",
        failure: "Вы не продвигаетесь.",
        critFailure: "Вы срываетесь и падаете.",
      },
      en: {
        summary: "Athletics check to climb a slope or a surface with handholds.",
        critSuccess: "You Climb 5 feet and maintain a secure hold.",
        success: "You Climb 5 feet.",
        failure: "You make no progress.",
        critFailure: "You fall.",
      },
    },
    swim: {
      ru: {
        summary: "Проверка Атлетики для перемещения в воде.",
        critSuccess: "Вы плывёте на 10 фт.",
        success: "Вы плывёте на 5 фт.",
        failure: "Вы не продвигаетесь.",
        critFailure: "Вы теряете опору и погружаетесь в воду.",
      },
      en: {
        summary: "Athletics check to move through water.",
        critSuccess: "You Swim 10 feet.",
        success: "You Swim 5 feet.",
        failure: "You make no progress.",
        critFailure: "You lose your hold and sink in the water.",
      },
    },
    "high-jump": {
      ru: {
        summary: "Проверка Атлетики для вертикального прыжка; результат определяет высоту.",
        critSuccess: "Вы прыгаете на 8 фт. вверх, плюс 5 фт. за каждые 10 выше КС.",
        success: "Вы прыгаете на 5 фт. вверх, плюс 5 фт. за каждые 10 выше КС.",
        failure: "Вы совершаете обычный Прыжок (Leap), не достигая заданной высоты.",
        critFailure: "Вы не достигаете высоты и падаете Ничком (Prone).",
      },
      en: {
        summary: "Athletics check to jump vertically; the result determines the height reached.",
        critSuccess: "You jump 8 feet high, plus 5 feet for every 10 by which you exceed the DC.",
        success: "You jump 5 feet high, plus 5 feet for every 10 by which you exceed the DC.",
        failure: "You make a normal Leap but don't reach the attempted height.",
        critFailure: "You fail to reach the height and fall Prone.",
      },
    },
    "long-jump": {
      ru: {
        summary: "Проверка Атлетики для прыжка в длину; дистанция зависит от результата и Скорости.",
        critSuccess: "Вы преодолеваете расстояние прыжка и увеличиваете его на 5 фт.",
        success: "Вы прыгаете на расстояние, равное результату проверки в футах (не больше Скорости).",
        failure: "Вы совершаете обычный Прыжок (Leap), не преодолевая заданное расстояние.",
        critFailure: "Вы не преодолеваете препятствие и падаете Ничком (Prone).",
      },
      en: {
        summary: "Athletics check to jump horizontally; distance depends on the result and your Speed.",
        critSuccess: "You clear the jump and increase its distance by 5 feet.",
        success: "You Leap a distance in feet equal to your check result, up to your Speed.",
        failure: "You make a normal Leap but don't clear the attempted distance.",
        critFailure: "You fail to clear the obstacle and fall Prone.",
      },
    },
    demoralize: {
      ru: {
        summary: "Проверка Запугивания против КС Воли цели; иммунитет длится 10 минут.",
        critSuccess: "Цель становится Испуганной 2 (Frightened 2) и получает иммунитет к вашему Запугиванию на 10 минут.",
        success: "Цель становится Испуганной 1 (Frightened 1) и получает иммунитет к вашему Запугиванию на 10 минут.",
        failure: "Без эффекта; цель получает иммунитет к вашему Запугиванию на 10 минут.",
        critFailure: "Без эффекта; цель получает иммунитет к вашему Запугиванию на 10 минут.",
      },
      en: {
        summary: "Intimidation check against the target's Will DC; immunity lasts 10 minutes.",
        critSuccess: "The target becomes Frightened 2 and is immune to your Demoralize for 10 minutes.",
        success: "The target becomes Frightened 1 and is immune to your Demoralize for 10 minutes.",
        failure: "No effect; the target is immune to your Demoralize for 10 minutes.",
        critFailure: "No effect; the target is immune to your Demoralize for 10 minutes.",
      },
    },
    feint: {
      ru: {
        summary: "Проверка Обмана против КС Восприятия цели; действует только на ваши ближние атаки.",
        critSuccess: "Цель Застигнута врасплох (Off-Guard) против ваших ближних атак до конца вашего следующего хода.",
        success: "Цель Застигнута врасплох (Off-Guard) против вашей следующей ближней атаки до конца текущего хода.",
        failure: "Без эффекта.",
        critFailure: "Вы Застигнуты врасплох (Off-Guard) против ближних атак цели до конца её следующего хода.",
      },
      en: {
        summary: "Deception check against the target's Perception DC; applies only to your melee attacks.",
        critSuccess: "The target is Off-Guard against your melee attacks until the end of your next turn.",
        success: "The target is Off-Guard against your next melee attack before the end of this turn.",
        failure: "No effect.",
        critFailure: "You are Off-Guard against the target's melee attacks until the end of its next turn.",
      },
    },
    "create-diversion": {
      ru: {
        summary: "Проверка Обмана против КС Восприятия наблюдателей.",
        critSuccess: "Вы становитесь Скрытым (Hidden) от существ, чьи КС Восприятия вы превзошли, до конца хода.",
        success: "Вы становитесь Скрытым (Hidden) от существ, чьи КС Восприятия вы превзошли, до конца хода.",
        failure: "Отвлечь внимание не удалось; существа получают +4 к КС Восприятия против ваших попыток Отвлечь внимание на 1 минуту.",
        critFailure: "Отвлечь внимание не удалось; существа получают +4 к КС Восприятия против ваших попыток Отвлечь внимание на 1 минуту.",
      },
      en: {
        summary: "Deception check against the Perception DCs of observers.",
        critSuccess: "You become Hidden from creatures whose Perception DC you exceed until the end of your turn.",
        success: "You become Hidden from creatures whose Perception DC you exceed until the end of your turn.",
        failure: "You fail to create a diversion; creatures gain +4 to Perception DCs against your Diversion attempts for 1 minute.",
        critFailure: "You fail to create a diversion; creatures gain +4 to Perception DCs against your Diversion attempts for 1 minute.",
      },
    },
    hide: {
      ru: {
        summary: "Проверка Скрытности против КС Восприятия существ, от которых вы прячетесь; требуется укрытие или сокрытие.",
        critSuccess: "Вы становитесь Необнаруженным (Undetected) для существ, чей КС Восприятия вы превзошли.",
        success: "Вы становитесь Скрытым (Hidden) для существ, чей КС Восприятия вы превзошли.",
        failure: "Вы не скрылись и остаетесь замечены.",
        critFailure: "Вы не скрылись; ваше местоположение становится очевидным наблюдателям.",
      },
      en: {
        summary: "Stealth check against the Perception DCs of creatures from which you have cover or concealment.",
        critSuccess: "You become Undetected by creatures whose Perception DC you exceed.",
        success: "You become Hidden from creatures whose Perception DC you exceed.",
        failure: "You fail to hide and remain observed.",
        critFailure: "You fail to hide and reveal your position to observers.",
      },
    },
    sneak: {
      ru: {
        summary: "Проверка Скрытности против КС Восприятия наблюдателей; перемещайтесь не более чем на половину Скорости.",
        critSuccess: "Вы перемещаетесь до половины Скорости и становитесь Необнаруженным (Undetected) для наблюдателей.",
        success: "Вы перемещаетесь до половины Скорости и остаетесь Скрытым (Hidden) от наблюдателей.",
        failure: "Вы перемещаетесь, но наблюдатели обнаруживают вас.",
        critFailure: "Вы не продвигаетесь и раскрываете себя наблюдателям.",
      },
      en: {
        summary: "Stealth check against observers' Perception DCs; move no more than half your Speed.",
        critSuccess: "Move up to half your Speed and become Undetected by observers.",
        success: "Move up to half your Speed and remain Hidden from observers.",
        failure: "You move, but observers detect you.",
        critFailure: "You make no progress and reveal yourself to observers.",
      },
    },
    seek: {
      ru: {
        summary: "Скрытая проверка Восприятия для поиска существ и объектов в области.",
        critSuccess: "Вы находите существо или объект и точно определяете его местоположение.",
        success: "Вы находите существо или объект, который искали.",
        failure: "Вы ничего не находите.",
        critFailure: "Вы ошибочно считаете, что обнаружили цель, или неверно определяете её местоположение.",
      },
      en: {
        summary: "Secret Perception check to search an area for creatures or objects.",
        critSuccess: "You find the creature or object and pinpoint its location.",
        success: "You find the creature or object you were searching for.",
        failure: "You find nothing.",
        critFailure: "You get a false indication that you found the target or misidentify its location.",
      },
    },
    "sense-motive": {
      ru: {
        summary: "Скрытая проверка Восприятия против КС Обмана существа.",
        critSuccess: "Вы узнаёте истинные намерения существа и замечаете обман.",
        success: "Вы понимаете, лжёт ли существо, и получаете общее представление о его намерениях.",
        failure: "Вы не можете определить намерения существа.",
        critFailure: "Вы неверно оцениваете намерения существа.",
      },
      en: {
        summary: "Secret Perception check against a creature's Deception DC.",
        critSuccess: "You discern the creature's true intentions and detect its lies.",
        success: "You can tell whether the creature is lying and gain a general sense of its intentions.",
        failure: "You can't determine the creature's intentions.",
        critFailure: "You misread the creature's intentions.",
      },
    },
    "recall-knowledge": {
      ru: {
        summary: "Скрытая проверка подходящего навыка; тип и КС определяет ведущий.",
        critSuccess: "Вы вспоминаете полезную информацию и дополнительный факт о предмете.",
        success: "Вы вспоминаете один полезный факт о предмете.",
        failure: "Вы не вспоминаете полезной информации.",
        critFailure: "Вы вспоминаете неверную информацию и считаете её правдой.",
      },
      en: {
        summary: "Secret check using an appropriate skill; the GM determines the topic and DC.",
        critSuccess: "You recall useful information and an additional fact about the subject.",
        success: "You recall one useful fact about the subject.",
        failure: "You recall no useful information.",
        critFailure: "You recall incorrect information and believe it to be true.",
      },
    },
    stabilize: {
      ru: {
        summary: "Проверка Медицины КС 15, чтобы помочь существу с состоянием Умирающий.",
        critSuccess: "Уменьшите Умирание цели на 2.",
        success: "Уменьшите Умирание цели на 1; при Умирании 0 цель стабилизируется.",
        failure: "Без эффекта.",
        critFailure: "Увеличьте Умирание цели на 1.",
      },
      en: {
        summary: "Medicine check against DC 15 to help a creature with the Dying condition.",
        critSuccess: "Reduce the target's Dying value by 2.",
        success: "Reduce the target's Dying value by 1; at Dying 0, it stabilizes.",
        failure: "No effect.",
        critFailure: "Increase the target's Dying value by 1.",
      },
    },
    "command-animal": {
      ru: {
        summary: "Проверка Природы против КС Воли животного, чтобы попросить его выполнить простое действие.",
        critSuccess: "Животное выполняет просьбу и может исполнить дополнительное простое действие.",
        success: "Животное выполняет просьбу.",
        failure: "Животное отказывается выполнять просьбу.",
        critFailure: "Животное отказывается и может стать враждебным; решение за ведущим.",
      },
      en: {
        summary: "Nature check against an animal's Will DC to ask it to perform a simple action.",
        critSuccess: "The animal complies and can perform an additional simple action.",
        success: "The animal complies with your request.",
        failure: "The animal refuses your request.",
        critFailure: "The animal refuses and might become hostile, at the GM's discretion.",
      },
    },
    "raise-shield": {
      ru: {
        summary: "Без проверки: щит даёт +2 обстоятельства к КБ (или указанный бонус предмета) до начала вашего следующего хода; затем его можно использовать для Блока щитом.",
        critSuccess: "Действие без проверки: щит поднят до начала вашего следующего хода.",
        success: "Действие без проверки: щит поднят до начала вашего следующего хода.",
        failure: "Действие без проверки: щит не поднят.",
        critFailure: "Действие без проверки: щит не поднят.",
      },
      en: {
        summary: "No check: your shield grants a +2 circumstance bonus to AC (or its listed item bonus) until the start of your next turn and can be used to Shield Block.",
        critSuccess: "No check: your shield is raised until the start of your next turn.",
        success: "No check: your shield is raised until the start of your next turn.",
        failure: "No check: the shield isn't raised.",
        critFailure: "No check: the shield isn't raised.",
      },
    },
    "take-cover": {
      ru: {
        summary: "Без проверки: стандартное укрытие даёт +2 обстоятельства к КБ; если укрытие позволяет, улучшите его до большого (+4 обстоятельства к КБ). Эффект длится до выхода из укрытия или начала движения.",
        critSuccess: "Действие без проверки: вы получаете преимущества Укрыться до выхода из укрытия или начала движения.",
        success: "Действие без проверки: вы получаете преимущества Укрыться до выхода из укрытия или начала движения.",
        failure: "Действие без проверки: подходящего укрытия нет — эффект не получен.",
        critFailure: "Действие без проверки: подходящего укрытия нет — эффект не получен.",
      },
      en: {
        summary: "No check: standard cover grants a +2 circumstance bonus to AC; if the cover allows, improve it to greater cover (+4 circumstance to AC). The benefit lasts until you leave cover or move.",
        critSuccess: "No check: gain Take Cover's benefits until you leave cover or move.",
        success: "No check: gain Take Cover's benefits until you leave cover or move.",
        failure: "No check: no suitable cover, so you gain no benefit.",
        critFailure: "No check: no suitable cover, so you gain no benefit.",
      },
    },
    "drop-prone": {
      ru: {
        summary: "Вы добровольно падаете Ничком (Prone); встать можно действием Встать.",
        critSuccess: "Действие без проверки: вы становитесь Ничком (Prone).",
        success: "Действие без проверки: вы становитесь Ничком (Prone).",
        failure: "Действие без проверки: состояние не меняется.",
        critFailure: "Действие без проверки: состояние не меняется.",
      },
      en: {
        summary: "You voluntarily fall Prone; use the Stand action to get up.",
        critSuccess: "No check: you fall Prone.",
        success: "No check: you fall Prone.",
        failure: "No check: your condition doesn't change.",
        critFailure: "No check: your condition doesn't change.",
      },
    },
    "point-out": {
      ru: {
        summary: "Одно действие без проверки: укажите на замеченное существо, которое для вас Необнаружено; оно становится Скрытым для ваших союзников, а не Необнаруженным.",
        critSuccess: "Без проверки: союзники узнают местоположение существа; оно Скрыто для них.",
        success: "Без проверки: союзники узнают местоположение существа; оно Скрыто для них.",
        failure: "Без проверки: вы не можете указать на существо, которое сами не замечаете.",
        critFailure: "Без проверки: вы не можете указать на существо, которое сами не замечаете.",
      },
      en: {
        summary: "One action, no check: indicate a creature you have noticed but that is Undetected to you; it becomes Hidden to your allies, not Undetected.",
        critSuccess: "No check: your allies learn the creature's location; it is Hidden to them.",
        success: "No check: your allies learn the creature's location; it is Hidden to them.",
        failure: "No check: you can't point out a creature you haven't noticed.",
        critFailure: "No check: you can't point out a creature you haven't noticed.",
      },
    },
    aid: {
      ru: {
        summary: "Реакцией помогите союзнику: потратьте действие подготовки, а затем проверку против КС 15 или КС задачи.",
        critSuccess: "Вы помогаете: союзник получает +2 обстоятельства к проверке (или +3/+4 при экспертном/легендарном мастерстве).",
        success: "Вы помогаете: союзник получает +1 обстоятельства к проверке.",
        failure: "Вы не помогаете; при критическом провале вместо этого даёте -1 обстоятельства.",
        critFailure: "Вы мешаете: союзник получает -1 обстоятельства к проверке.",
      },
      en: {
        summary: "Use your reaction after preparing to Aid an ally; check against DC 15 or the task's DC.",
        critSuccess: "You Aid: the ally gains +2 circumstance (or +3/+4 with expert/legendary proficiency).",
        success: "You Aid: the ally gains a +1 circumstance bonus.",
        failure: "You provide no benefit; on a critical failure, instead impose a -1 circumstance penalty.",
        critFailure: "You interfere: the ally takes a -1 circumstance penalty to the check.",
      },
    },
    "treat-wounds": {
      ru: {
        summary: "Проверка Медицины с выбранным КС; повторное лечение той же цели — через 1 час.",
        critSuccess: "Восстанавливает 4d8 ХП (+бонус за повышенный КС) и снимает состояние Ранен (Wounded).",
        success: "Восстанавливает 2d8 ХП (+бонус за повышенный КС) и снимает состояние Ранен (Wounded).",
        failure: "Без эффекта.",
        critFailure: "Цель получает 1d8 урона.",
      },
      en: {
        summary: "Medicine check against the chosen DC; treat the same target again after 1 hour.",
        critSuccess: "Restore 4d8 HP (plus the higher-DC bonus) and remove Wounded.",
        success: "Restore 2d8 HP (plus the higher-DC bonus) and remove Wounded.",
        failure: "No effect.",
        critFailure: "The target takes 1d8 damage.",
      },
    },
    "treat-poison": {
      ru: {
        summary: "Проверка Медицины против КС яда; помогает против его дальнейших эффектов.",
        critSuccess: "Цель получает +4 обстоятельства к следующему спасброску против яда.",
        success: "Цель получает +2 обстоятельства к следующему спасброску против яда.",
        failure: "Без эффекта.",
        critFailure: "Цель получает -2 обстоятельства к следующему спасброску против яда.",
      },
      en: {
        summary: "Medicine check against the poison's DC to mitigate its further effects.",
        critSuccess: "The target gains a +4 circumstance bonus to its next save against the poison.",
        success: "The target gains a +2 circumstance bonus to its next save against the poison.",
        failure: "No effect.",
        critFailure: "The target takes a -2 circumstance penalty to its next save against the poison.",
      },
    },
    repair: {
      ru: {
        summary: "Проверка Ремесла; требуется набор для ремонта и обычно 10 минут работы.",
        critSuccess: "Восстановите предмету 10 ХП (20/30/40 при экспертном/мастерском/легендарном мастерстве).",
        success: "Восстановите предмету 5 ХП (10/15/20 при экспертном/мастерском/легендарном мастерстве).",
        failure: "Предмет не восстановлен.",
        critFailure: "Предмет не восстановлен и получает 1d6 урона.",
      },
      en: {
        summary: "Crafting check; repair kit and usually 10 minutes of work are required.",
        critSuccess: "Restore 10 HP to the item (20/30/40 with expert/master/legendary proficiency).",
        success: "Restore 5 HP to the item (10/15/20 with expert/master/legendary proficiency).",
        failure: "The item isn't repaired.",
        critFailure: "The item isn't repaired and takes 1d6 damage.",
      },
    },
    "pick-lock": {
      ru: {
        summary: "Проверка Воровства против КС замка; сложный замок может требовать нескольких успехов.",
        critSuccess: "Вы получаете 2 успеха к вскрытию замка.",
        success: "Вы получаете 1 успех к вскрытию замка.",
        failure: "Вы не продвигаетесь.",
        critFailure: "Вы не продвигаетесь и теряете 1 накопленный успех.",
      },
      en: {
        summary: "Thievery check against the lock's DC; a complex lock can require multiple successes.",
        critSuccess: "You gain 2 successes toward picking the lock.",
        success: "You gain 1 success toward picking the lock.",
        failure: "You make no progress.",
        critFailure: "You make no progress and lose 1 accumulated success.",
      },
    },
    "disable-device": {
      ru: {
        summary: "Скрытая проверка Воровства против КС устройства или опасности; может требовать несколько действий.",
        critSuccess: "Вы получаете 2 успеха к отключению устройства.",
        success: "Вы получаете 1 успех к отключению устройства.",
        failure: "Вы не продвигаетесь.",
        critFailure: "Вы запускаете устройство или активируете опасность.",
      },
      en: {
        summary: "Secret Thievery check against the device or hazard DC; complex devices can require multiple actions.",
        critSuccess: "You gain 2 successes toward disabling the device.",
        success: "You gain 1 success toward disabling the device.",
        failure: "You make no progress.",
        critFailure: "You trigger the device or set off the hazard.",
      },
    },
    "palm-object": {
      ru: {
        summary: "Проверка Воровства против КС Восприятия наблюдателей, чтобы незаметно спрятать предмет в ладони.",
        critSuccess: "Вы прячете предмет, и наблюдатели не замечают попытку.",
        success: "Вы прячете предмет; внимательные наблюдатели могут заметить действие.",
        failure: "Вы не смогли спрятать предмет.",
        critFailure: "Вы не смогли спрятать предмет, и попытка становится очевидной.",
      },
      en: {
        summary: "Thievery check against observers' Perception DCs to palm an object without notice.",
        critSuccess: "You palm the object without observers noticing the attempt.",
        success: "You palm the object; alert observers might notice the attempt.",
        failure: "You fail to palm the object.",
        critFailure: "You fail to palm the object and your attempt is obvious.",
      },
    },
    steal: {
      ru: {
        summary: "Проверка Воровства против КС Восприятия существа; размер предмета и доступность ограничивают попытку.",
        critSuccess: "Вы крадёте предмет, не привлекая внимания цели.",
        success: "Вы крадёте предмет; цель может заметить пропажу или вашу попытку.",
        failure: "Вы не крадёте предмет.",
        critFailure: "Вы не крадёте предмет, и цель замечает попытку.",
      },
      en: {
        summary: "Thievery check against a creature's Perception DC; item size and access can limit the attempt.",
        critSuccess: "You steal the item without the target noticing.",
        success: "You steal the item; the target might notice the theft or your attempt.",
        failure: "You fail to steal the item.",
        critFailure: "You fail to steal the item, and the target notices your attempt.",
      },
    },
    lie: {
      ru: {
        summary: "Проверка Обмана против КС Восприятия слушателей; это социальный конфликтный навык.",
        critSuccess: "Слушатель верит лжи и не заподозрит её без явных доказательств.",
        success: "Слушатель верит лжи, пока не столкнётся с причиной усомниться.",
        failure: "Слушатель не верит лжи.",
        critFailure: "Слушатель понимает, что вы лжёте, и может стать враждебным.",
      },
      en: {
        summary: "Deception check against listeners' Perception DCs; this is a social conflict skill.",
        critSuccess: "The listener believes the lie and won't suspect it without clear evidence.",
        success: "The listener believes the lie until given a reason to doubt it.",
        failure: "The listener doesn't believe the lie.",
        critFailure: "The listener realizes you're lying and might become hostile.",
      },
    },
    request: {
      ru: {
        summary: "Проверка Дипломатии против КС Воли существа; просьба должна быть разумной.",
        critSuccess: "Существо выполняет просьбу и может предложить дополнительную помощь.",
        success: "Существо выполняет просьбу в разумных пределах.",
        failure: "Существо отказывает.",
        critFailure: "Существо отказывает и его отношение может ухудшиться.",
      },
      en: {
        summary: "Diplomacy check against a creature's Will DC; the request must be reasonable.",
        critSuccess: "The creature grants the request and might offer additional help.",
        success: "The creature grants the request within reason.",
        failure: "The creature refuses.",
        critFailure: "The creature refuses and its attitude might worsen.",
      },
    },
    "make-impression": {
      ru: {
        summary: "Проверка Дипломатии против КС Воли, чтобы изменить отношение слушателей; обычно требуется 1 минута.",
        critSuccess: "Отношение цели улучшается на две ступени.",
        success: "Отношение цели улучшается на одну ступень.",
        failure: "Отношение цели не меняется.",
        critFailure: "Отношение цели ухудшается на одну ступень.",
      },
      en: {
        summary: "Diplomacy check against the target's Will DC to influence its attitude; this usually takes 1 minute.",
        critSuccess: "The target's attitude improves by two steps.",
        success: "The target's attitude improves by one step.",
        failure: "The target's attitude doesn't change.",
        critFailure: "The target's attitude worsens by one step.",
      },
    },
    "gather-info": {
      ru: {
        summary: "Проверка Дипломатии во время сбора сведений в поселении; результат обычно готов через 1 час.",
        critSuccess: "Вы узнаёте точную информацию и дополнительную полезную деталь.",
        success: "Вы находите полезные сведения по теме.",
        failure: "Вы не находите полезной информации.",
        critFailure: "Вы получаете ложные или вводящие в заблуждение сведения.",
      },
      en: {
        summary: "Diplomacy check while gathering information in a settlement; results usually take 1 hour.",
        critSuccess: "You learn precise information and an additional useful detail.",
        success: "You find useful information on the topic.",
        failure: "You find no useful information.",
        critFailure: "You receive false or misleading information.",
      },
    },
    perform: {
      ru: {
        summary: "Проверка Выступления; КС зависит от аудитории и сложности произведения.",
        critSuccess: "Выступление превосходит ожидания аудитории; ведущий назначает особенно благоприятный отклик.",
        success: "Выступление удаётся и производит ожидаемое впечатление.",
        failure: "Выступление не удаётся; аудитория не впечатлена.",
        critFailure: "Выступление проваливается и может вызвать насмешки или недовольство.",
      },
      en: {
        summary: "Performance check; the DC depends on the audience and the work's difficulty.",
        critSuccess: "Your performance exceeds expectations; the GM determines an especially favorable reaction.",
        success: "Your performance succeeds and makes the expected impression.",
        failure: "Your performance fails to impress the audience.",
        critFailure: "Your performance goes poorly and might provoke ridicule or displeasure.",
      },
    },
    craft: {
      ru: {
        summary: "Проверка Ремесла для создания предмета по формуле; расход материалов и время зависят от результата.",
        critSuccess: "Вы создаёте предмет и уменьшаете его остаточную стоимость; ведущий определяет точную экономию.",
        success: "Вы создаёте предмет или продолжаете работу, оплачивая остаток его стоимости.",
        failure: "Вы не продвигаетесь; материалы не расходуются.",
        critFailure: "Вы не продвигаетесь и теряете материалы на 10% стоимости предмета.",
      },
      en: {
        summary: "Crafting check to Craft an item from a formula; material cost and time depend on the result.",
        critSuccess: "You Craft the item and reduce its remaining cost; the GM determines the exact savings.",
        success: "You Craft the item or continue working and pay its remaining cost.",
        failure: "You make no progress and expend no materials.",
        critFailure: "You make no progress and lose materials worth 10% of the item's Price.",
      },
    },
    "earn-income": {
      ru: {
        summary: "Проверка навыка за период простоя; доход зависит от уровня задачи и таблицы заработка.",
        critSuccess: "Вы зарабатываете доход на уровень задачи на одну ступень выше.",
        success: "Вы зарабатываете доход на уровень задачи.",
        failure: "Вы зарабатываете доход на уровень задачи на одну ступень ниже.",
        critFailure: "Вы не зарабатываете; вместо этого теряете средства, равные доходу при провале.",
      },
      en: {
        summary: "Skill check during downtime; earnings depend on the task level and Earn Income table.",
        critSuccess: "You earn income at one level above the task level.",
        success: "You earn income at the task level.",
        failure: "You earn income at one level below the task level.",
        critFailure: "You earn nothing and instead lose money equal to the failure's income.",
      },
    },
    subsist: {
      ru: {
        summary: "Скрытая проверка Выживания во время простоя, чтобы найти еду и кров.",
        critSuccess: "Вы обеспечиваете пропитание себе и ещё 4 существам; при избытке — дополнительный доход.",
        success: "Вы обеспечиваете пропитание себе и ещё одному существу.",
        failure: "Вы находите достаточно пропитания только для себя и расходуете припасы.",
        critFailure: "Вы не находите пропитания и подвергаетесь опасности голода или непогоды.",
      },
      en: {
        summary: "Secret Survival check during downtime to find food and shelter.",
        critSuccess: "You Subsist for yourself and 4 additional creatures; a surplus can provide extra income.",
        success: "You Subsist for yourself and one additional creature.",
        failure: "You find enough to Subsist only for yourself and expend supplies.",
        critFailure: "You find no sustenance and face the dangers of hunger or exposure.",
      },
    },
  };

  // Agile MAP variants and the three presentation methods for Create a
  // Diversion use the same underlying action outcomes; their distinct ids
  // preserve the authored BAM buttons and chat-card identity.
  for (const [variantId, baseId] of [
    ["escape-agile", "escape"],
    ["grapple-agile", "grapple"],
    ["trip-agile", "trip"],
    ["force-open-agile", "force-open"],
    ["reposition-agile", "reposition"],
    ["disarm-agile", "disarm"],
    ["shove-agile", "shove"],
    ["create-diversion-gestures", "create-diversion"],
    ["create-diversion-words", "create-diversion"],
    ["create-diversion-trick", "create-diversion"],
  ]) {
    BASIC_ACTION_OUTCOMES[variantId] = BASIC_ACTION_OUTCOMES[baseId];
  }

  function getBasicActionOutcomes(actionId) {
    return BASIC_ACTION_OUTCOMES[String(actionId || "").toLowerCase()] || null;
  }

  return {
    BASIC_ACTION_OUTCOMES,
    getBasicActionOutcomes,
  };
});
