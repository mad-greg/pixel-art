"""First names by decade of birth and family names, for the invented residents of the diorama."""

from __future__ import annotations

import random

# (born up to, women, men): what children in and around Zürich were called in those years
SWISS = [
    (1948, "Elisabeth Margrit Ruth Rosmarie Heidi Verena Hedwig Martha Erika Gertrud Hanna Alice Irma Klara Trudi Ursula Annemarie Dora Nelly Silvia Lotti Emmi",
     "Hans Walter Werner Kurt Max Ernst Heinz Peter Fritz Rudolf Paul Karl Alfred Willi Hansruedi Bruno Otto Robert Jakob Albert Erwin Emil"),
    (1960, "Ursula Verena Elisabeth Margrit Ruth Heidi Rosmarie Susanna Silvia Christine Monika Erika Marianne Barbara Regula Therese Brigitte Esther Maya Katharina Vreni Doris",
     "Peter Hans Urs Rolf Kurt Bruno Heinz Beat Markus Rudolf Werner Walter Paul Jürg Ernst Roland Robert Martin Ueli Max Christoph Hansjörg"),
    (1975, "Claudia Sandra Barbara Brigitte Daniela Monika Nicole Karin Susanne Gabriela Andrea Christine Regula Franziska Cornelia Petra Manuela Beatrice Jacqueline Ursina Denise Judith",
     "Daniel Thomas Markus Martin Andreas Peter Christian Urs Beat Stefan Marcel Roger Reto Patrick René Rolf Roland Michael Bruno Christoph Philipp Adrian"),
    (1990, "Nicole Sandra Daniela Andrea Claudia Stefanie Simone Sarah Nadine Martina Corinne Melanie Michèle Sabrina Tanja Anja Katrin Sibylle Franziska Christina Julia Eva Nadja Seraina",
     "Daniel Michael Thomas Christian Patrick Marco Stefan Simon Marc Andreas David Reto Philipp Pascal Adrian Roman Fabian Oliver Dominik Matthias Lukas Tobias Raphael Sandro"),
    (2005, "Laura Sarah Lea Julia Vanessa Michelle Jessica Nina Céline Selina Fabienne Lisa Anna Jana Carmen Tamara Livia Rahel Alina Noemi Chiara Sophie Luana Elena",
     "Luca Jan Kevin Joel Nico David Simon Fabio Marco Lukas Tim Dario Yannick Silvan Noah Severin Robin Samuel Jonas Cyrill Florian Timo Nils Raphael"),
    (2030, "Mia Emma Lena Anna Sofia Lara Elena Leonie Nina Lina Laura Emilia Mila Lia Ella Nora Malea Elin Amelie Zoe Alina Julia Luisa Valentina Olivia Yara Charlotte Juna Romy Lou",
     "Noah Luca Leon Matteo Liam Elias Leo Nino Julian Levin Gabriel Finn Samuel Lio Louis Ben Emil David Aurel Theo Lian Jonas Laurin Henry Nael Malik Valentin Moritz Anton Oskar"),
]
SWISS_FAMILIES = (
    "Müller Meier Schmid Keller Weber Huber Schneider Meyer Steiner Fischer Baumann Frei Brunner Gerber Widmer Zimmermann Moser Graf Wyss Roth Suter Baumgartner Bachmann Studer Bucher "
    "Berger Kaufmann Kunz Hofer Bühler Lüthi Lehmann Marti Egger Schwarz Peter Arnold Kuhn Vogel Gisler Ziegler Stucki Ammann Schärer Rüegg Hunziker Pfister Bieri Tanner Zürcher Locher "
    "Furrer Wehrli Gasser Hürlimann Bolliger Senn Walser Bossard Aebi Fehr Hess Kälin Stalder Portmann Rickenbacher Nägeli Zollinger Leuthold Schwarzenbach Hotz Streuli Bruppacher Wettstein "
    "Isler Trümpler Landolt Syz Naef Honegger Bosshard Kägi Sigrist Spörri Weidmann Rutz Frick Abegg Stäheli Oertli Hauser Reichmuth Schuler Betschart Camenzind Ott Ruoss Gyr Tobler Diener"
).split()

# share among the foreign residents (an assumption, not a figure): women, men, girls, boys, families
ABROAD = {
    "de": (32, "Katharina Anne Kerstin Silke Julia Christine Heike Birgit Friederike Johanna Svenja Ulrike", "Jens Torsten Carsten Matthias Jan Holger Stephan Sebastian Florian Christoph Henning Ralf",
           "Clara Frieda Greta Marlene Ida Mathilda Helene Johanna", "Paul Jakob Karl Maximilian Friedrich Konstantin Johann Hannes",
           "Schulze Hoffmann Krüger Lange Hartmann Werner Krause Brandt Vogt Winkler Lorenz Albrecht Seidel Kühn Pohl Engel Dietrich Reimann Petersen Hansen"),
    "en": (14, "Emily Rachel Claire Hannah Megan Kate Alison Victoria Fiona Heather", "James Andrew Richard Matthew Benjamin Jonathan Simon Neil Graham Stuart",
           "Olivia Isla Poppy Grace Alice Sophie", "Oliver Harry George Jack Henry Oscar", "Harrison Bennett Clarke Murphy Campbell Fletcher Reynolds Mitchell Hughes Parker Sullivan Lawson"),
    "it": (11, "Francesca Giulia Chiara Paola Silvia Elisa Federica Valeria", "Marco Andrea Alessandro Stefano Luca Giovanni Paolo Davide",
           "Aurora Giulia Beatrice Bianca", "Leonardo Lorenzo Tommaso Edoardo", "Rossi Ferrari Romano Colombo Ricci Marino Greco Conti Mancini Lombardi Moretti Barbieri"),
    "fr": (7, "Camille Aurélie Sophie Nathalie Claire Isabelle Hélène", "Julien Nicolas Pierre Antoine Guillaume Olivier Laurent", "Louise Chloé Inès Manon", "Hugo Arthur Gabriel Jules",
           "Martin Bernard Dubois Laurent Lefebvre Moreau Girard Fontaine Rousseau Blanchard"),
    "es": (9, "Marta Lucía Carmen Ana Inês Catarina Paula Sofia", "Javier Carlos Miguel João Diego Pedro Rui Alejandro", "Lucía Martina Carla Matilde", "Mateo Hugo Tiago Pablo",
           "García Fernández López Martínez Silva Santos Ferreira Pereira Navarro Costa Torres Ramos"),
    "at": (5, "Eva Elisabeth Magdalena Theresa Birgit", "Wolfgang Gerhard Lukas Bernhard Georg", "Valentina Rosa Marie", "Xaver Felix Ferdinand", "Gruber Pichler Wallner Leitner Hofer Eder Reiter Haas"),
    "nl": (6, "Marieke Sanne Femke Ingrid Annika Kristin", "Pieter Jeroen Bas Erik Lars Henrik", "Sanne Freya Astrid", "Daan Magnus Emil", "van Dijk Jansen de Vries Bakker Lindström Nilsen Andersson Sørensen".replace("van Dijk", "van_Dijk").replace("de Vries", "de_Vries")),
    "in": (5, "Priya Anjali Kavita Neha Divya", "Rahul Vikram Arjun Sanjay Amit", "Anaya Diya Meera", "Aarav Vihaan Rohan", "Sharma Patel Iyer Reddy Mehta Nair Kapoor Rao"),
    "asia": (4, "Mei Yuki Jia Hana Li", "Wei Kenji Jun Hiroshi Hao", "Emi Lily Sora", "Ren Kai Leon", "Chen Wang Tanaka Kim Sato Zhang Park Lin"),
    "east": (7, "Jelena Katarzyna Ivana Magdalena Olena Marija", "Marko Piotr Nikola Tomasz Ivan Milan", "Mila Zofia Hana", "Luka Jakub Filip", "Petrović Kowalski Novak Jovanović Nowak Horvat Kovács Marković"),
}


def cohort(born, sex):
    for until, women, men in SWISS:
        if born <= until:
            return (women if sex == "f" else men).split()
    raise ValueError(born)


class Names:
    """Hands out names so that nobody shares a full name with somebody else, and brothers and sisters are called differently."""

    def __init__(self, rng: random.Random):
        self.rng, self.used = rng, set()

    def origin(self):
        return self.rng.choices(list(ABROAD), [v[0] for v in ABROAD.values()])[0]

    def family(self, origin=None):
        return self.rng.choice(ABROAD[origin][5].split()).replace("_", " ") if origin else self.rng.choice(SWISS_FAMILIES)

    def first(self, sex, age, year, family, origin=None, taken=()):
        for k in range(90):
            if origin and k < 40 and (age >= 18 or self.rng.random() < 0.55):
                _, women, men, girls, boys, _ = ABROAD[origin]
                name = self.rng.choice(((girls if age < 18 else women) if sex == "f" else (boys if age < 18 else men)).split())
            else:
                name = self.rng.choice(cohort(year - age, sex))
            if name not in taken and f"{name} {family}" not in self.used:
                self.used.add(f"{name} {family}")
                return name
        raise RuntimeError("no name left")
