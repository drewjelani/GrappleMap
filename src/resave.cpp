// grapplemap-resave: load a database and save it again (the editor's load/save path).
// Used by the round-trip test: for a canonical database, the output is byte-identical
// to the input.

#include "persistence.hpp"

using namespace GrappleMap;

int main(int const argc, char const * const * const argv)
{
	try
	{
		if (argc != 3)
		{
			std::cerr << "usage: grapplemap-resave <input-db> <output-db | ->\n";
			return 2;
		}

		Graph const g = loadGraph(string(argv[1]));

		if (string(argv[2]) == "-") save(g, std::cout);
		else save(g, string(argv[2]));
	}
	catch (std::exception const & e)
	{
		std::cerr << "error: " << e.what() << '\n';
		return 1;
	}
}
